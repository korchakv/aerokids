from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from test_lesson_control import School


def setup_calendar(client, count=8):
    s = School(client, count=count)
    s.today = datetime.now(ZoneInfo("Europe/Kyiv")).date()
    s.other = s.post("/groups", name="Second", capacity=6)["id"]
    s.slots = [s.post("/group-schedules", group_id=gid, weekday=(s.today+timedelta(days=i)).weekday(),
                      start_time="16:00")["id"] for i,gid in enumerate([s.group,s.other,s.group],1)]
    s.url = f"/students/{s.sid}"
    s.options = lambda: s.get(s.url+"/schedule-options")
    s.visits = lambda: s.options()["visits"]
    s.change = lambda ids, day=0: client.put(s.url+"/personal-schedule", headers=s.headers, json={
        "effective_on":str(s.today+timedelta(days=day)), "plan_id":s.plan, "schedule_ids":ids,
        "frequency":len(ids) or 1, "mode":"weekly" if ids else "flexible"})
    s.reserve = lambda target, source=None: client.post(s.url+"/bookings", headers=s.headers,
        json={"source_id":source,"target_id":target,"plan_id":s.plan})
    return s


def roster(s, visit):
    return {r["student_id"] for r in s.get(f"/groups/{visit['group']}/roster?lesson_id={visit['id']}")}


def test_two_groups_one_balance_and_one_renewal(client):
    s = setup_calendar(client, 2)
    assert s.options()["suggestions"]
    assert s.change(s.slots[:2]).status_code == 204
    a,b,c,d = s.visits()[:4]
    assert [s.sid in roster(s,x) for x in [a,b,c,d]] == [True, True, False, True]
    s.pay(s.charge())
    s.mark(a["id"])
    assert s.balance() == 1
    assert s.get()["rows"][0]["due"] == b["start"][:10]
    s.mark(b["id"])
    s.mark(b["id"])
    assert s.balance() == 0
    assert len(s.get("/payments")) == 2
    assert next(p for p in s.get("/payments") if p["status"]=="pending")["due_date"] == d["start"][:10]


def test_move_only_once_preserves_following_week(client):
    s = setup_calendar(client)
    s.pay(s.charge())
    a,b,c,d = s.visits()[:4]
    assert s.reserve(b["id"], a["id"]).status_code == 204
    assert s.reserve(b["id"], a["id"]).status_code == 409
    assert [s.sid in roster(s,x) for x in [a,b,c,d]] == [False,True,True,True]
    assert s.balance()==8
    s.mark(a["id"], code=409)
    s.mark(b["id"])
    assert s.balance()==7
    assert client.delete(s.url+"/bookings/"+b["id"],headers=s.headers).status_code==409


def test_flexible_booking_charge_and_undo(client):
    s = setup_calendar(client)
    assert s.change([]).status_code==204
    a,b = s.visits()[:2]
    assert s.reserve(b["id"]).status_code==204
    assert s.sid not in roster(s,a) and s.sid in roster(s,b)
    s.pay(s.charge())
    assert client.delete(s.url+"/bookings/"+b["id"],headers=s.headers).status_code==204
    assert s.sid not in roster(s,b)
    assert s.reserve(b["id"]).status_code==204
    s.mark(b["id"])
    assert s.balance()==7


def test_effective_date_and_capacity(client):
    s = setup_calendar(client)
    a,b,c,d = s.visits()[:4]
    assert s.change([s.slots[1]], 2).status_code==204
    assert [s.sid in roster(s,x) for x in [a,b,c,d]] == [True,True,False,False]
    for i in range(6):
        sid = s.post("/students",first_name="Child " + chr(65+i))["id"]
        s.post("/enrollments",student_id=sid,group_id=s.group,started_at=str(s.today+timedelta(days=2)))
    assert s.reserve(c["id"]).status_code==409
    assert s.change([s.slots[2]],2).status_code==409
    assert s.sid in roster(s,b)


def test_student_registry_uses_only_booked_dates(client):
    s = setup_calendar(client, 1)
    assert s.change([s.slots[2]]).status_code == 204
    s.pay(s.charge())
    a, b, c, d = s.visits()[:4]
    def check_due(visit):
        assert s.get("/workspace/students/page")["items"][0]["billing"]["next_due_date"] == visit["start"][:10]
        assert s.get()["rows"][0]["due"] == visit["start"][:10]
    check_due(c)
    assert s.reserve(d["id"], c["id"]).status_code == 204
    check_due(d)
    assert client.delete(s.url+"/bookings/"+d["id"], headers=s.headers).status_code == 204
    check_due(c)


def test_one_off_uses_only_one_seat_and_blocks_full_group_enrollment(client):
    s = setup_calendar(client)
    a, b = s.visits()[:2]
    assert s.reserve(b["id"], a["id"]).status_code == 204
    for i in range(5):
        sid = s.post("/students", first_name="Child " + chr(65+i))["id"]
        s.post("/enrollments", student_id=sid, group_id=s.other)
    last = s.post("/students", first_name="Last")["id"]
    assert client.post("/enrollments", headers=s.headers,
        json={"student_id":last, "group_id":s.other}).status_code == 409
    assert len(roster(s,b)) == 6
    assert client.delete(s.url+"/bookings/"+b["id"], headers=s.headers).status_code == 204
    s.post("/enrollments", student_id=last, group_id=s.other)
    assert s.reserve(b["id"], a["id"]).status_code == 409
    assert s.sid in roster(s,a)


def test_paid_first_visit_moved_earlier_and_absence_correction(client):
    s = setup_calendar(client, 2)
    assert s.change([s.slots[2]]).status_code == 204
    a, b, c = s.visits()[:3]
    s.pay(s.charge())
    assert s.reserve(b["id"], c["id"]).status_code == 204
    assert s.get(f"/groups/{s.other}/roster?lesson_id={b['id']}")[0]["booking_kind"] == "moved"
    no_show = s.mark(b["id"], "absent", consume=True)
    assert not no_show["consume_lesson"] and not no_show["pending_unit"]
    assert s.balance() == 2
    present = s.mark(b["id"])
    assert present["consume_lesson"] and not present["pending_unit"]
    assert s.balance() == 1
    s.mark(b["id"], "excused")
    assert s.balance() == 2


def test_flexible_student_returned_to_waiting_releases_unmarked_seats(client):
    s = setup_calendar(client)
    assert s.change([]).status_code == 204
    a, b = s.visits()[:2]
    assert s.reserve(a["id"]).status_code == 204
    assert s.reserve(b["id"]).status_code == 204
    s.mark(a["id"])
    assert client.post(s.url+"/return-to-waiting", headers=s.headers).is_success
    assert s.sid in roster(s,a)
    assert s.sid not in roster(s,b)
