export type PersonalDataHit = {
  cpr: boolean;
  email: boolean;
  phone: boolean;
};

const CPR = /(?:^|[^\d])(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])\d{2}-?\d{4}(?!\d)/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /(?:\+45|0045)[\s.-]?(?:\d[\s.-]?){8}(?!\d)|(?:^|[^\d])\d{2}[\s.-]\d{2}[\s.-]\d{2}[\s.-]\d{2}(?!\d)/;

export function scanPersonalData(value: string): PersonalDataHit {
  const text = value.replace(/\u00a0/g, " ");
  return {
    cpr: CPR.test(text),
    email: EMAIL.test(text),
    phone: PHONE.test(text),
  };
}

export function personalDataFound(hit: PersonalDataHit): boolean {
  return hit.cpr || hit.email || hit.phone;
}

export function personalDataLabel(hit: PersonalDataHit): string {
  const parts = [
    hit.cpr ? "et CPR-nummer" : "",
    hit.email ? "en e-mailadresse" : "",
    hit.phone ? "et telefonnummer" : "",
  ].filter(Boolean);
  if (parts.length <= 1) return parts[0] || "";
  return `${parts.slice(0, -1).join(", ")} og ${parts[parts.length - 1]}`;
}
