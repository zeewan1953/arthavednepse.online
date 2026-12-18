export type NepaliEvent = {
  bsDate: string; // YYYY-MM-DD (BS)
  adDate: string; // YYYY-MM-DD (AD)
  name: string;
  category: "government_holiday" | "public_holiday" | "festival" | "tithi" | "national_day";
  isGovernmentHoliday?: boolean;
  isPublicHoliday?: boolean;
  tithi?: string;
  description?: string;
};

// Sample data for BS 2082 (AD 2025-2026). Extend per year.
// Note: verify against official calendar before relying.
export const NEPALI_EVENTS: NepaliEvent[] = [
  { bsDate: "2082-01-01", adDate: "2025-04-14", name: "नेपाली नयाँ वर्ष", category: "national_day", isPublicHoliday: true, description: "विक्रम संवत् नयाँ वर्ष" },
  { bsDate: "2082-01-19", adDate: "2025-05-01", name: "श्रमिक दिवस", category: "public_holiday", isPublicHoliday: true },
  { bsDate: "2082-04-15", adDate: "2025-07-29", name: "नाग पञ्चमी", category: "festival", tithi: "पञ्चमी" },
  { bsDate: "2082-05-03", adDate: "2025-08-16", name: "श्रीकृष्ण जन्माष्टमी", category: "festival", tithi: "अष्टमी" },
  { bsDate: "2082-05-19", adDate: "2025-09-01", name: "ऋषि पञ्चमी", category: "festival", tithi: "पञ्चमी" },
  { bsDate: "2082-06-05", adDate: "2025-09-17", name: "घटस्थापना (दशैं शुरु)", category: "festival" },
  { bsDate: "2082-06-14", adDate: "2025-09-26", name: "फूलपाती", category: "festival" },
  { bsDate: "2082-06-15", adDate: "2025-09-27", name: "महाअष्टमी", category: "festival", tithi: "अष्टमी" },
  { bsDate: "2082-06-16", adDate: "2025-09-28", name: "महानवमी", category: "festival", tithi: "नवमी" },
  { bsDate: "2082-06-17", adDate: "2025-09-29", name: "विजया दशमी", category: "government_holiday", isGovernmentHoliday: true, isPublicHoliday: true, tithi: "दशमी" },
  { bsDate: "2082-07-03", adDate: "2025-10-16", name: "लक्ष्मी पूजा (तिहार)", category: "festival" },
  { bsDate: "2082-07-04", adDate: "2025-10-17", name: "गोवर्धन पूजा", category: "festival" },
  { bsDate: "2082-07-05", adDate: "2025-10-18", name: "भाइ टीका", category: "government_holiday", isGovernmentHoliday: true, isPublicHoliday: true },
  { bsDate: "2082-07-19", adDate: "2025-11-01", name: "छठ पर्व", category: "festival" },
  { bsDate: "2082-08-15", adDate: "2025-11-29", name: "उधौली पर्व", category: "festival" },
  { bsDate: "2082-10-10", adDate: "2026-01-24", name: "सरस्वती पूजा", category: "festival" },
  { bsDate: "2082-11-02", adDate: "2026-02-16", name: "महाशिवरात्री", category: "government_holiday", isGovernmentHoliday: true, isPublicHoliday: true },
  { bsDate: "2082-11-19", adDate: "2026-03-05", name: "होली", category: "government_holiday", isGovernmentHoliday: true, isPublicHoliday: true },
];

export function eventsForMonth(year: number, month: number): NepaliEvent[] {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return NEPALI_EVENTS.filter((e) => e.bsDate.startsWith(prefix));
}

export function eventsForDate(bsDate: string): NepaliEvent[] {
  return NEPALI_EVENTS.filter((e) => e.bsDate === bsDate);
}
