"""Date-effective personal timetables and single-session reservations."""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from itertools import combinations
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.models.core import (
    Attendance, AvailabilityPreference, CrmStatus, Enrollment, EnrollmentStatus, Group, GroupSchedule,
    LessonBooking, LessonSession, LessonStatus, Location, PersonalSchedule, Student, StudentAvailability,
    StudentStatus, StudentSubscription, SubscriptionPlan, SubscriptionStatus, TrialLesson, TrialStatus,
    Payment, PaymentStatus, PaymentTransaction,
)
from app.models.hardening import IndividualLessonSession, LessonDerivedBilling
from app.services import crm, hardening, weekly_attendance as weekly


class Pattern(BaseModel):
    mode: Literal["weekly", "flexible"]
    effective_on: date
    frequency: int = Field(ge=1, le=2)
    schedule_ids: list[UUID] = Field(default_factory=list, max_length=2)
    plan_id: UUID


class Reservation(BaseModel):
    source_id: UUID | None = None
    target_id: UUID
    plan_id: UUID


def pattern_on(db, org, sid, day):
    return db.scalar(select(PersonalSchedule).where(PersonalSchedule.organization_id == org,
        PersonalSchedule.student_id == sid, PersonalSchedule.effective_on <= day)
        .order_by(PersonalSchedule.effective_on.desc()).limit(1))


def matches(pattern, gid, start):
    return any(s["group"] == str(gid) and s["weekday"] == start.weekday()
               and s["time"] == start.strftime("%H:%M") for s in pattern.slots)


def apply_roster(db, org, lesson, local, enrolled, scheduled):
    rules = db.scalars(select(PersonalSchedule).where(PersonalSchedule.organization_id == org,
        PersonalSchedule.student_id.in_(enrolled), PersonalSchedule.effective_on <= local.date())
        .order_by(PersonalSchedule.effective_on))
    for rule in rules:
        (scheduled.add if matches(rule, lesson.group_id, local) else scheduled.discard)(rule.student_id)
    for entry in db.scalars(select(LessonBooking).where(LessonBooking.organization_id == org,
            LessonBooking.session_id == lesson.id)):
        (scheduled.add if entry.included else scheduled.discard)(entry.student_id)
    return scheduled


def tariff_for(db, org, sid, day, lesson_id=None):
    if lesson_id:
        entry = db.get(LessonBooking, (sid, lesson_id))
        if entry and entry.organization_id == org and entry.included:
            return entry.plan_id
    rule = pattern_on(db, org, sid, day)
    return rule.plan_id if rule else None


def next_dates(db, org, ids, start, *, upcoming=False, include_legacy=False):
    """Optionally include pupils with legacy weekly schedules. A missing date means no scheduled visit."""
    rules = defaultdict(list)
    for p in db.scalars(select(PersonalSchedule).where(PersonalSchedule.organization_id == org,
            PersonalSchedule.student_id.in_(ids)).order_by(PersonalSchedule.effective_on.desc())):
        rules[p.student_id].append(p)
    overrides = defaultdict(dict)
    for b in db.scalars(select(LessonBooking).where(LessonBooking.organization_id == org,
            LessonBooking.student_id.in_(ids))):
        overrides[b.student_id][b.session_id] = b.included
    people = set(ids) if include_legacy else set(rules) | set(overrides)
    if not people:
        return {}
    zone = hardening.organization_timezone(db, org)
    enroll = defaultdict(dict)
    for e in db.scalars(select(Enrollment).where(Enrollment.organization_id == org,
            Enrollment.student_id.in_(people))):
        enroll[e.student_id][e.group_id] = e
    history = weekly.schedule_history(db, org, list({g for rows in enroll.values() for g in rows}), list(people))
    since = datetime.combine(start, datetime.min.time(), zone).astimezone(timezone.utc)
    stmt = select(LessonSession).where(LessonSession.organization_id == org, LessonSession.starts_at >= since,
        LessonSession.status != LessonStatus.CANCELLED)
    if upcoming:
        stmt = stmt.where(LessonSession.status == LessonStatus.SCHEDULED, LessonSession.starts_at > datetime.now(timezone.utc))
    results = dict.fromkeys(people)
    for lesson in db.scalars(stmt.order_by(LessonSession.starts_at)):
        local = weekly.lesson_local_start(lesson.starts_at, zone)
        day = local.date()
        for sid in tuple(people):
            e = enroll[sid].get(lesson.group_id)
            rule = weekly.rule_on(rules[sid], day)
            regular = e and e.started_at <= day and (not e.ended_at or e.ended_at >= day) and (
                matches(rule, lesson.group_id, local) if rule else
                weekly.is_expected(history.get((lesson.group_id, sid), []), local))
            if overrides[sid].get(lesson.id, regular):
                results[sid] = day
                people.remove(sid)
        if not people:
            break
    return results


def require_legacy(db, org, sid):
    if db.scalar(select(PersonalSchedule.student_id).where(PersonalSchedule.organization_id == org,
            PersonalSchedule.student_id == sid).limit(1)):
        raise HTTPException(409, "Змінюйте індивідуальний графік у картці учня")


def overlaps(t, minutes, other, length):
    return t < other + timedelta(minutes=length) and other < t + timedelta(minutes=minutes)


def capacity(group):
    return min(6, group.capacity if group.capacity is not None else 6)


class Calendar:
    """Batch load the school's existing seats, including paused pupils and trials."""
    def __init__(self, db, org, sid, start):
        self.org, self.sid = org, sid
        self.zone = hardening.organization_timezone(db, org)
        self.today = hardening.organization_today(db, org)
        self.start = start or self.today
        self.now = datetime.now(timezone.utc)
        self.student = crm.scoped_get(db, Student, org, sid)
        def rows(model, *where):
            return db.scalars(select(model).where(model.organization_id == org, *where))
        self.groups = {g.id: g for g in rows(Group, Group.is_active.is_(True))}
        self.slots = {s.id: s for s in rows(GroupSchedule, GroupSchedule.is_active.is_(True))
                      if s.group_id in self.groups}
        self.locations = {l.id: l.name for l in rows(Location)}
        self.preferences = list(rows(StudentAvailability, StudentAvailability.student_id == sid))
        self.enrolled = defaultdict(dict)
        self.rules = defaultdict(list)
        self.boundaries = {self.start}
        for e in rows(Enrollment, (Enrollment.ended_at.is_(None) | (Enrollment.ended_at >= self.today))):
            self.enrolled[e.group_id][e.student_id] = e
            self.boundaries.add(e.started_at)
        for p in rows(PersonalSchedule):
            self.rules[p.student_id].append(p)
            self.boundaries.add(p.effective_on)
        for versions in self.rules.values():
            versions.sort(key=lambda p: p.effective_on, reverse=True)
        self.history = weekly.schedule_history(db, org, list(self.groups))
        for versions in self.history.values():
            self.boundaries.update(v.effective_on for v in versions)
        self.exceptions = defaultdict(dict)
        self.trials = defaultdict(set)
        self.marked = defaultdict(set)
        self.sessions = {}
        self.by_group = defaultdict(list)
        self.individual = [(weekly.group_start_utc(x.starts_at), x.duration_minutes)
            for x in rows(IndividualLessonSession, IndividualLessonSession.student_id == sid,
                          IndividualLessonSession.status == "scheduled")]
        for lesson in rows(LessonSession, LessonSession.status == LessonStatus.SCHEDULED,
                           LessonSession.starts_at > self.now):
            if lesson.group_id in self.groups:
                self.sessions[lesson.id] = lesson
                self.by_group[lesson.group_id].append(lesson)
        for b in rows(LessonBooking, LessonBooking.session_id.in_(list(self.sessions))):
            self.exceptions[b.session_id][b.student_id] = b
        for t in rows(TrialLesson, TrialLesson.status == TrialStatus.SCHEDULED):
            self.trials[t.lesson_session_id].add(t.student_id)
            if t.student_id == sid:
                self.individual.append((weekly.group_start_utc(t.starts_at), 60))
        for a in rows(Attendance, Attendance.session_id.in_(list(self.sessions))):
            self.marked[a.session_id].add(a.student_id)

    def regular(self, gid, start, sid):
        e = self.enrolled[gid].get(sid)
        if not e or e.started_at > start.date() or (e.ended_at and e.ended_at < start.date()):
            return False
        rule = weekly.rule_on(self.rules[sid], start.date())
        return matches(rule, gid, start) if rule else weekly.is_expected(self.history.get((gid, sid), []), start)

    def seats(self, gid, start, lid=None):
        result = {sid for sid in self.enrolled[gid] if self.regular(gid, start, sid)}
        if lid:
            for sid, b in self.exceptions[lid].items():
                (result.add if b.included else result.discard)(sid)
            result.update(self.trials[lid] | self.marked[lid])
        return result

    def local(self, lesson):
        return weekly.lesson_local_start(lesson.starts_at, self.zone)

    def remaining(self, slot):
        gid = slot.group_id
        earliest = max(self.start, slot.starts_on or self.start)
        # Check the first occurrence after every change of the recurring roster,
        # even beyond the materialized session window.
        dates = {max(earliest, d) for d in self.boundaries}
        starts = [datetime.combine(d + timedelta(days=(slot.weekday-d.weekday()) % 7), slot.start_time, self.zone)
                  for d in dates]
        occupied = [len(self.seats(gid, t) - {self.sid}) for t in starts]
        for lesson in self.by_group[gid]:
            t = self.local(lesson)
            if t.date() >= earliest and t.weekday() == slot.weekday and t.time() == slot.start_time:
                occupied.append(len(self.seats(gid, t, lesson.id) - {self.sid}))
        return max(0, capacity(self.groups[gid]) - max(occupied))

    def slot_info(self, slot):
        group = self.groups[slot.group_id]
        age = self.student.age_at_inquiry
        if self.student.birth_date:
            dob = self.student.birth_date
            age = self.start.year - dob.year - ((self.start.month,self.start.day) < (dob.month,dob.day))
        age_ok = not age or (not group.min_age or age >= group.min_age) and (not group.max_age or age <= group.max_age)
        end = (datetime.combine(self.start, slot.start_time) + timedelta(minutes=slot.duration_minutes)).time()
        prefs = [p.preference for p in self.preferences if p.weekday == slot.weekday
                 and p.start_time <= slot.start_time and p.end_time >= end]
        loc = self.student.preferred_location_id
        score = (4 if AvailabilityPreference.PREFERRED in prefs else 2 if AvailabilityPreference.POSSIBLE in prefs
                 else 0) + int(bool(loc and loc == group.location_id))
        return dict(id=slot.id, group=group.id, name=group.name, weekday=slot.weekday,
            time=slot.start_time.strftime("%H:%M"), minutes=slot.duration_minutes,
            location=self.locations.get(group.location_id), free=self.remaining(slot),
            level=group.curriculum_completed_through, age_ok=bool(age_ok),
            avoid=AvailabilityPreference.AVOID in prefs, score=score, starts_on=slot.starts_on)

    def visits(self):
        result = []
        for x in sorted(self.sessions.values(), key=lambda x: x.starts_at):
            t = self.local(x)
            seats = self.seats(x.group_id, t, x.id)
            entry = self.exceptions[x.id].get(self.sid)
            result.append(dict(id=x.id, group=x.group_id, name=self.groups[x.group_id].name,
                start=t.isoformat(), minutes=x.duration_minutes, location=self.locations.get(x.location_id or self.groups[x.group_id].location_id),
                free=max(0, capacity(self.groups[x.group_id])-len(seats)), booked=self.sid in seats,
                locked=self.sid in self.marked[x.id] or self.sid in self.trials[x.id],
                source=entry.source_id if entry else None, exception=entry is not None))
        return result

    def options(self, db):
        slots = sorted((self.slot_info(s) for s in self.slots.values()), key=lambda r: (r["weekday"],r["time"],r["name"]))
        valid = [r for r in slots if r["free"] and r["age_ok"] and not r["avoid"]]
        valid.sort(key=lambda r: -r["score"])
        pairs = [(a,b) for a,b in combinations(valid, 2) if a["weekday"] != b["weekday"]]
        pairs.sort(key=lambda pair: (pair[0]["level"] != pair[1]["level"], -sum(s["score"] for s in pair)))
        plans = list(db.scalars(select(SubscriptionPlan).where(SubscriptionPlan.organization_id == self.org,
            SubscriptionPlan.is_active.is_(True), SubscriptionPlan.lessons_included > 0,
            SubscriptionPlan.usage_mode != "period").order_by(SubscriptionPlan.name)))
        packs = list(db.scalars(select(StudentSubscription).where(StudentSubscription.organization_id == self.org,
            StudentSubscription.student_id == self.sid, StudentSubscription.group_id.is_not(None),
            StudentSubscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.EXPIRED]))
            .order_by(StudentSubscription.starts_on.desc())))
        active = weekly.rule_on(self.rules[self.sid], self.start)
        return dict(today=self.today, slots=slots, visits=self.visits(),
            plans=[dict(id=p.id, name=p.name, count=p.lessons_included) for p in plans],
            plan_id=active.plan_id if active else next((p.plan_id for p in packs if p.plan_id in {x.id for x in plans}),None),
            mode=active.mode if active else None, frequency=active.frequency if active else None,
            selected=[slot.id for slot in self.slots.values() if any(
                s["group"] == str(slot.group_id) and s["weekday"] == slot.weekday
                and s["time"] == slot.start_time.strftime("%H:%M") for s in active.slots)] if active else [
                slot.id for slot in self.slots.values() if self.regular(slot.group_id,
                    datetime.combine(self.start+timedelta(days=(slot.weekday-self.start.weekday())%7),slot.start_time,self.zone), self.sid)],
            suggestions=[[a["id"],b["id"]] for a,b in pairs[:3]], singles=[s["id"] for s in valid[:3]],
            history=[dict(day=p.effective_on, mode=p.mode, slots=p.slots) for p in self.rules[self.sid]])


def validate_plan(db, org, pid):
    plan = crm.scoped_get(db, SubscriptionPlan, org, pid)
    if not plan.is_active or not plan.lessons_included or plan.usage_mode == "period":
        raise HTTPException(422, "Оберіть активний тариф із кількістю занять")
    return plan


def lock_calendar(db, org, sid, start, sessions=()):
    if sessions:
        list(db.scalars(select(LessonSession.id).where(LessonSession.organization_id == org,
            LessonSession.id.in_(sessions)).order_by(LessonSession.id).with_for_update()))
    student = db.scalar(select(Student).where(Student.organization_id == org, Student.id == sid).with_for_update())
    if not student:
        raise HTTPException(404, "Учня не знайдено")
    if student.student_status in (StudentStatus.PAUSED, StudentStatus.ARCHIVED):
        raise HTTPException(409, "Спочатку відновіть навчання учня")
    # Serialize seat checks with enrollment, lesson moves and group edits.
    list(db.scalars(select(Group.id).where(Group.organization_id == org,
        Group.is_active.is_(True)).order_by(Group.id).with_for_update()))
    return Calendar(db, org, sid, start)


def update_deadline(db, org, sid, pid):
    db.flush()
    from app.core.config import settings
    if not settings.legacy_invoice_billing:
        return
    for pack, payment, lesson in db.execute(select(StudentSubscription, Payment, LessonSession)
            .join(Payment, Payment.subscription_id == StudentSubscription.id)
            .join(LessonDerivedBilling, LessonDerivedBilling.payment_id == Payment.id)
            .join(LessonSession, LessonSession.id == LessonDerivedBilling.session_id)
            .where(StudentSubscription.organization_id == org, StudentSubscription.student_id == sid,
                   StudentSubscription.plan_id == pid, Payment.status == PaymentStatus.PENDING,
                   ~select(PaymentTransaction.id).where(PaymentTransaction.payment_id == Payment.id).exists())):
        if hardening._subscription_used_units(db, org, pack.id):
            continue
        after = hardening.group_lesson_date(db, org, lesson) + timedelta(days=1)
        due = next_dates(db, org, [sid], after).get(sid)
        payment.due_date = due
        pack.starts_on = due or after
        pack.ends_on = crm._subscription_end_date(pack.starts_on, pack.period_days)


def check_conflict(cal, t, minutes, ignore=()):
    if any(overlaps(t, minutes, start, length) for start, length in cal.individual):
        raise HTTPException(409, "Час перетинається з індивідуальним або пробним заняттям")
    for lesson in cal.sessions.values():
        if lesson.id in ignore:
            continue
        local = cal.local(lesson)
        if overlaps(t, minutes, local, lesson.duration_minutes) and cal.sid in cal.seats(lesson.group_id, local, lesson.id):
            raise HTTPException(409, "На цей час учень вже має заняття")


def save(db, org, sid, data, actor):
    from app.services.enrollment_hardening import _archive_episode
    cal = lock_calendar(db, org, sid, data.effective_on)
    validate_plan(db, org, data.plan_id)
    if cal.start < cal.today or any(p.effective_on > cal.start for p in cal.rules[sid]):
        raise HTTPException(409, "Виберіть дату від сьогодні та не раніше запланованої зміни графіка")
    if len(set(data.schedule_ids)) != (data.frequency if data.mode == "weekly" else 0) or len(set(data.schedule_ids)) != len(data.schedule_ids):
        raise HTTPException(422, "Кількість вибраних годин має відповідати частоті")
    chosen = []
    for key in data.schedule_ids:
        slot = cal.slots.get(key)
        if not slot:
            raise HTTPException(409, "Цього часу вже немає в розкладі")
        info = cal.slot_info(slot)
        if not info["free"]:
            raise HTTPException(409, "На цей час немає вільних місць")
        if any(r["weekday"] == slot.weekday for r in chosen):
            raise HTTPException(409, "Виберіть різні дні тижня")
        chosen.append(dict(id=str(key), group=str(slot.group_id), name=info["name"],
            weekday=slot.weekday, time=info["time"], minutes=slot.duration_minutes))
        for start, length in cal.individual:
            local = start.astimezone(cal.zone)
            if local.date() >= cal.start and local.weekday() == slot.weekday and overlaps(
                    datetime.combine(local.date(), slot.start_time, cal.zone), slot.duration_minutes, local, length):
                raise HTTPException(409, "Є перетин з індивідуальним або пробним заняттям")
        for lid, entries in cal.exceptions.items():
            if sid not in entries or not entries[sid].included:
                continue
            lesson = cal.sessions[lid]
            local = cal.local(lesson)
            if local.date() >= cal.start and local.weekday() == slot.weekday and overlaps(
                    datetime.combine(local.date(), slot.start_time, cal.zone), slot.duration_minutes, local, lesson.duration_minutes):
                raise HTTPException(409, "Є разовий запис на цей час. Спочатку скасуйте його")
    for lid, entries in cal.exceptions.items():
        if sid in entries and cal.local(cal.sessions[lid]).date() >= cal.start and entries[sid].plan_id != data.plan_id:
            raise HTTPException(409, "Майбутні перенесення мають інший тариф")
    selected = {UUID(s["group"]) for s in chosen}
    rows = {e.group_id:e for e in db.scalars(select(Enrollment).where(
        Enrollment.organization_id == org, Enrollment.student_id == sid))}
    for gid, e in rows.items():
        if gid not in selected and e.status != EnrollmentStatus.FINISHED:
            e.status = EnrollmentStatus.FINISHED
            e.ended_at = max(e.started_at, cal.start - timedelta(days=1))
    for gid in selected:
        e = rows.get(gid)
        if not e:
            e = Enrollment(organization_id=org, student_id=sid, group_id=gid, started_at=cal.start)
            db.add(e)
        elif e.status == EnrollmentStatus.FINISHED:
            if not e.ended_at or e.ended_at < cal.start - timedelta(days=1):
                if not e.ended_at or e.ended_at >= e.started_at:
                    _archive_episode(db, org, e)
                e.started_at = cal.start
        elif e.started_at > cal.start:
            e.started_at = cal.start
        e.status, e.ended_at = EnrollmentStatus.ACTIVE, None
    row = db.get(PersonalSchedule, (sid, cal.start))
    if row is None:
        row = PersonalSchedule(organization_id=org, student_id=sid, effective_on=cal.start)
        db.add(row)
    row.mode, row.frequency, row.plan_id, row.slots = data.mode, data.frequency, data.plan_id, chosen
    cal.student.student_status = StudentStatus.ACTIVE
    cal.student.crm_status = CrmStatus.ENROLLED
    cal.student.next_contact_at = cal.student.deferred_until = None
    cal.student.deferred_reason = cal.student.deferred_note = None
    crm.record_audit(db, org, "student", sid, "schedule.pattern", data.model_dump(mode="json"), actor)
    update_deadline(db, org, sid, data.plan_id)
    db.commit()


def reserve(db, org, sid, data, actor):
    target, source = data.target_id, data.source_id
    cal = lock_calendar(db, org, sid, None, [target] + ([source] if source else []))
    validate_plan(db, org, data.plan_id)
    lesson = cal.sessions.get(target)
    if not lesson or (source and source not in cal.sessions) or source == target:
        raise HTTPException(409, "Оберіть різні майбутні заняття")
    local = cal.local(lesson)
    rule = weekly.rule_on(cal.rules[sid], local.date())
    if rule and rule.plan_id != data.plan_id:
        raise HTTPException(409, "Тариф не збігається з графіком учня")
    if cal.student.student_status != StudentStatus.ACTIVE:
        raise HTTPException(409, "Спочатку зарахуйте учня")
    seats = cal.seats(lesson.group_id, local, target)
    if sid in seats or sid in cal.exceptions[target]:
        raise HTTPException(409, "Це заняття вже є у графіку або його перенесено")
    if len(seats) >= capacity(cal.groups[lesson.group_id]):
        raise HTTPException(409, "На занятті немає місць")
    check_conflict(cal, local, lesson.duration_minutes, [source, target])
    if source:
        original = cal.sessions[source]
        start = cal.local(original)
        previous = weekly.rule_on(cal.rules[sid], start.date())
        if previous and previous.plan_id != data.plan_id:
            raise HTTPException(409, "Різні тарифи для цих дат")
        if (not cal.regular(original.group_id, start, sid) or sid in cal.exceptions[source]
                or sid in cal.marked[source] or sid in cal.trials[source]):
            raise HTTPException(409, "Переносити можна лише заплановане регулярне заняття без відміток")
        db.add(LessonBooking(organization_id=org, student_id=sid, session_id=source,
            included=False, plan_id=data.plan_id))
    db.add(LessonBooking(organization_id=org, student_id=sid, session_id=target,
        included=True, source_id=source, plan_id=data.plan_id))
    crm.record_audit(db, org, "student", sid, "schedule.moved" if source else "schedule.booked",
        data.model_dump(mode="json"), actor)
    update_deadline(db, org, sid, data.plan_id)
    db.commit()


def cancel(db, org, sid, target, actor):
    booking = db.get(LessonBooking, (sid, target))
    if not booking or booking.organization_id != org or not booking.included:
        raise HTTPException(404, "Разовий запис не знайдено")
    source = booking.source_id
    cal = lock_calendar(db, org, sid, None, [target] + ([source] if source else []))
    if target not in cal.sessions or sid in cal.marked[target] or sid not in cal.exceptions[target]:
        raise HTTPException(409, "Цей запис уже не можна скасувати")
    if source:
        original = cal.sessions.get(source)
        if not original or sid in cal.marked[source]:
            raise HTTPException(409, "Початкове заняття вже недоступне")
        local = cal.local(original)
        if cal.regular(original.group_id, local, sid):
            check_conflict(cal, local, original.duration_minutes, [source, target])
            if len(cal.seats(original.group_id, local, source)) >= capacity(cal.groups[original.group_id]):
                raise HTTPException(409, "Початкове місце вже зайняте")
        db.delete(cal.exceptions[source][sid])
    db.delete(booking)
    crm.record_audit(db, org, "student", sid, "schedule.booking_cancelled", {"session":str(target)}, actor)
    update_deadline(db, org, sid, booking.plan_id)
    db.commit()


def charge_group(db, org, data):
    """Keep the group billing ledger separate from individual tuition."""
    sid = data.student_id
    db.scalar(select(Student.id).where(Student.organization_id == org, Student.id == sid).with_for_update())
    today = hardening.organization_today(db, org)
    rule = pattern_on(db, org, sid, max(data.starts_on, today))
    if not rule:
        rule = db.scalar(select(PersonalSchedule).where(PersonalSchedule.organization_id == org,
            PersonalSchedule.student_id == sid, PersonalSchedule.effective_on > today)
            .order_by(PersonalSchedule.effective_on).limit(1))
    if not rule or rule.plan_id != data.plan_id:
        if rule and data.group_id:
            raise HTTPException(409, "Тариф групового абонемента не збігається з індивідуальним графіком")
        return None
    if rule.slots:
        gid = UUID(rule.slots[0]["group"])
    else:
        gid = db.scalar(select(LessonSession.group_id).join(LessonBooking,
            LessonBooking.session_id == LessonSession.id).where(LessonBooking.organization_id == org,
            LessonBooking.student_id == sid, LessonBooking.included.is_(True), LessonBooking.plan_id == rule.plan_id,
            LessonSession.status != LessonStatus.CANCELLED).order_by(LessonSession.starts_at.desc()).limit(1))
        if not gid:
            raise HTTPException(409, "Спочатку виберіть заняття для гнучкого графіка")
    return data.model_copy(update={"group_id":gid,"starts_on":max(rule.effective_on, data.starts_on)})


def capacity_check(db, org, lesson, sid, trial_id=None):
    group = db.scalar(select(Group).where(Group.organization_id == org, Group.id == lesson.group_id).with_for_update())
    attending = hardening.lesson_roster_ids(db, org, lesson)
    trials = set(db.scalars(select(TrialLesson.student_id).where(TrialLesson.organization_id == org,
        TrialLesson.lesson_session_id == lesson.id, TrialLesson.status == TrialStatus.SCHEDULED,
        TrialLesson.id != trial_id)))
    if sid in attending or sid in trials or len(attending | trials) >= capacity(group):
        raise HTTPException(409, "Учень уже записаний або на цьому занятті немає місць")


def validate_legacy_seats(db, org, sid, gid, start, slot=None):
    """Legacy enrollment may occupy a seat already sold as a one-off."""
    db.scalar(select(Group.id).where(Group.organization_id == org, Group.id == gid).with_for_update())
    cal = Calendar(db, org, sid, start)
    for lesson in cal.by_group[gid]:
        t = cal.local(lesson)
        if t.date() < start or (slot and (t.weekday(), t.time()) != (slot.weekday, slot.start_time)):
            continue
        if sid in cal.exceptions[lesson.id]:
            continue
        if len(cal.seats(gid, t, lesson.id) - {sid}) >= capacity(cal.groups[gid]):
            raise HTTPException(409, "На одному із занять немає місць. Виберіть інші години у графіку учня")


def protect_session(db, org, lesson, local):
    booked = db.scalar(select(LessonBooking.student_id).where(LessonBooking.organization_id == org,
        LessonBooking.session_id == lesson.id).limit(1))
    if booked:
        raise HTTPException(409, "На заняття є разові записи або перенесення. Перевірте графіки учнів")
    students = hardening.historical_roster_ids(db, org, lesson.group_id, local.date())
    latest = {}
    for rule in db.scalars(select(PersonalSchedule).where(PersonalSchedule.organization_id == org,
            PersonalSchedule.student_id.in_(students), PersonalSchedule.effective_on <= local.date())
            .order_by(PersonalSchedule.effective_on)):
        latest[rule.student_id] = rule
    if any(matches(rule, lesson.group_id, local) for rule in latest.values()):
        raise HTTPException(409, "Цей час вибрано у графіку учня. Спочатку змініть графік учня")


def release_future_bookings(db, org, sid, actor):
    """Release unmarked future seats when a pupil leaves, preserving past exceptions."""
    future = list(db.scalars(select(LessonBooking)
        .join(LessonSession, LessonSession.id == LessonBooking.session_id)
        .where(LessonBooking.organization_id == org, LessonBooking.student_id == sid,
            LessonSession.organization_id == org, LessonSession.status == LessonStatus.SCHEDULED,
            LessonSession.starts_at > datetime.now(timezone.utc),
            ~select(Attendance.id).where(Attendance.organization_id == org, Attendance.student_id == sid,
                Attendance.session_id == LessonBooking.session_id).exists())))
    if future:
        crm.record_audit(db, org, "student", sid, "schedule.booking_cancelled",
            {"sessions": [str(b.session_id) for b in future]}, actor)
        for booking in future:
            db.delete(booking)
