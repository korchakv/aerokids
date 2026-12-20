import { normalizeUaPhone, personNameError } from "../../utils/contact";

export function parseLeadMessage(message: string) {
  const parts = message.split(/[,;\n]+/).map(part => part.trim()).filter(Boolean);
  const namePattern = /^(?:дитина|ім[’'ʼ]я дитини)\s*[:–-]\s*(.+)$/iu;
  const contactPattern = /^(?:мама|мама дитини|тато|батько|опікун|контакт|відповідальна особа)(?:\s*[:–-]\s*|\s+)(.+)$/iu;
  const agePattern = /^(?:вік\s*[:–-]?\s*)?(\d{1,2})(?:\s+(?:рік|роки|років|р\.))?$/iu;
  const phonePattern = /(?:\+?380[\s().-]*|0[\s().-]*)(?:\d[\s().-]*){8}\d/g;
  const phones = new Set([...message.matchAll(phonePattern)].map(match => normalizeUaPhone(match[0])).filter(Boolean));
  const agePart = parts.find(part => agePattern.test(part) && (/^вік/iu.test(part) || /(?:рік|роки|років|р\.)$/iu.test(part)));
  const age = Number(agePart?.match(agePattern)?.[1]);
  const explicitChild = parts.map(part => part.match(namePattern)?.[1]).find(Boolean);
  const first = parts[0];
  const child = explicitChild ?? (agePart && first !== agePart && !contactPattern.test(first) && !personNameError(first) ? first : "");
  const contact = parts.map(part => part.match(contactPattern)?.[1]).find(Boolean);
  return {
    child: child && !personNameError(child) ? child : "",
    contact: contact && !personNameError(contact) ? contact : "",
    age: Number.isInteger(age) && age >= 3 && age <= 25 ? age : undefined,
    phone: phones.size === 1 ? [...phones][0] ?? "" : "",
    ambiguousPhone: phones.size > 1,
  };
}
