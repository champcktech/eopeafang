import { ShiftInfo, DutyOfficer, PersonnelMember } from '../types';

export const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
export const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม'
];
export const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.'
];

/**
 * List of removed personnel who should not appear in the application
 */
export const REMOVED_PERSONNEL_NAMES = [
  'นพดล ปัญญา',
  'สมศักดิ์ สุริยะ',
  'ศุภชัย มั่นคง',
  'วิโรจน์ สมบูรณ์',
  'ธีรภัทร ชัยวงค์',
  'อัครเดช แก้วใจ'
];

/**
 * Checks if a person name matches any of the removed personnel
 */
export function isRemovedPersonnel(name: string): boolean {
  if (!name) return false;
  const clean = name.replace(/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)\s*/, '').trim();
  return REMOVED_PERSONNEL_NAMES.some((rm) => {
    const rmClean = rm.trim();
    return clean.includes(rmClean) || rmClean.includes(clean);
  });
}

/**
 * Calculates Thai day of week (อาทิตย์, จันทร์, ...) from day, month, and Buddhist era year
 */
export function calculateThaiDayOfWeek(dayNumber: number, monthName: string, yearBE: number): string {
  const monthIndex = THAI_MONTHS.indexOf(monthName);
  if (monthIndex === -1) return 'จันทร์';
  const yearAD = yearBE - 543;
  const d = new Date(yearAD, monthIndex, dayNumber);
  const dayIndex = d.getDay();
  return THAI_DAYS[dayIndex] || 'จันทร์';
}

/**
 * Returns current date details in Thailand (Asia/Bangkok GMT+7)
 */
export function getBangkokCurrentDate(date: Date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short'
    });
    const parts = formatter.formatToParts(date);
    const day = parseInt(parts.find((p) => p.type === 'day')?.value || '1', 10);
    const monthIndex = parseInt(parts.find((p) => p.type === 'month')?.value || '1', 10) - 1;
    const yearAD = parseInt(parts.find((p) => p.type === 'year')?.value || '2024', 10);
    
    // Calculate weekday in Bangkok
    const bDate = new Date(date.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
    const dayName = THAI_DAYS[bDate.getDay()];

    return {
      dayOfWeek: dayName,
      dayNumber: day,
      month: THAI_MONTHS[monthIndex],
      yearBE: yearAD + 543
    };
  } catch (e) {
    const dayIndex = date.getDay();
    return {
      dayOfWeek: THAI_DAYS[dayIndex],
      dayNumber: date.getDate(),
      month: THAI_MONTHS[date.getMonth()],
      yearBE: date.getFullYear() + 543
    };
  }
}

export function formatLineMessage(shift: ShiftInfo): string {
  const troubleshootersText = shift.troubleshooters
    .map(
      (ts, index) =>
        `${index + 1}. ${ts.name} ${ts.position} ${ts.phone}`
    )
    .join('\n');

  return `⚡ รายชื่อผู้ปฏิบัติงานเข้าเวร แก้ไฟฟ้าขัดข้อง ${shift.stationName}
📅 ประจำวัน ${shift.dayOfWeek} ที่ ${shift.dayNumber} เดือน ${shift.month} พ.ศ.${shift.yearBE}
⏰ เวลา ${shift.timeRange}

👷‍♂️ พนักงานแก้ไฟฟ้าขัดข้อง
${troubleshootersText}

📡 พนักงานสั่งงานแก้กระแสไฟฟ้าขัดข้อง E/O
${shift.eoOfficer.name} ${shift.eoOfficer.position} ${shift.eoOfficer.phone}

☎️ เบอร์โทรศัพท์ติดต่อ ${shift.mainPhone}
📞 PEA Contact Center ${shift.peaCallCenter}

🌐 ระบบตารางเวรออนไลน์: https://eopeafang.champ5698.workers.dev/`;
}

export function generateVCard(officer: DutyOfficer, stationName: string = 'กฟส.ฝาง'): string {
  const cleanPhone = officer.phone.replace(/[^0-9]/g, '');
  return `BEGIN:VCARD
VERSION:3.0
N:${officer.name};;;;
FN:${officer.name} ${officer.position}
ORG:การไฟฟ้าส่วนภูมิภาค ${stationName}
TITLE:${officer.roleTitle}
TEL;TYPE=CELL,VOICE:${cleanPhone}
NOTE:เวรแก้ไฟฟ้าขัดข้อง ${stationName}
END:VCARD`;
}

export function downloadVCard(officer: DutyOfficer, stationName: string = 'กฟส.ฝาง') {
  const vcardText = generateVCard(officer, stationName);
  const blob = new Blob([vcardText], { type: 'text/vcard;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${officer.name.replace(/\s+/g, '_')}_PEA.vcf`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.left = '-999999px';
      textarea.style.top = '-999999px';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const successful = document.execCommand('copy');
      document.body.removeChild(textarea);
      return successful;
    }
  } catch (err) {
    console.error('Failed to copy: ', err);
    return false;
  }
}

export function getPositionBadge(pos: string) {
  switch (pos.trim()) {
    case 'พชง.':
      return {
        code: 'พชง.',
        title: 'พนักงานช่าง',
        color: 'bg-purple-50 text-purple-700 border-purple-200',
        desc: 'พนักงานช่างไฟฟ้า PEA'
      };
    case 'ชชง.':
      return {
        code: 'ชชง.',
        title: 'ช่างชำนาญการ',
        color: 'bg-amber-50 text-amber-800 border-amber-200',
        desc: 'ช่างชำนาญการ / ช่างปฏิบัติการ'
      };
    default:
      return {
        code: pos,
        title: pos,
        color: 'bg-slate-100 text-slate-700 border-slate-200',
        desc: pos
      };
  }
}

export interface ParsedLineShiftResult {
  matchedFields: string[];
  dayOfWeek?: string;
  dayNumber?: number;
  month?: string;
  yearBE?: number;
  timeRange?: string;
  shiftName?: string;
  eoOfficer?: DutyOfficer;
  troubleshooters?: DutyOfficer[];
  mainPhone?: string;
}

const stripTitle = (name: string) =>
  name
    .replace(/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.|ส\.อ\.|จ\.ส\.อ\.)\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

const extractPhoneFromText = (text: string): string => {
  const match = text.match(/0\d{1,2}[-\s]?\d{3}[-\s]?\d{3,4}|0\d{8,9}/);
  if (!match) return '';
  const raw = match[0].replace(/[^0-9]/g, '');
  if (raw.length === 10) return `${raw.slice(0, 3)}-${raw.slice(3)}`;
  if (raw.length === 9) return `${raw.slice(0, 3)}-${raw.slice(3)}`;
  return match[0].trim();
};

const matchPersonnel = (text: string, personnelList: PersonnelMember[]): PersonnelMember | undefined => {
  const normalized = stripTitle(text)
    .replace(/\(?(พชง\.?|ชชง\.?)\)?/g, '')
    .replace(/0\d{1,2}[-\s]?\d{3}[-\s]?\d{3,4}|0\d{8,9}/g, '')
    .replace(/^\d+[.)]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return undefined;

  return personnelList.find((m) => {
    const cleanMember = stripTitle(m.name);
    const firstName = cleanMember.split(' ')[0];
    return (
      text.includes(cleanMember) ||
      normalized.includes(cleanMember) ||
      cleanMember.includes(normalized) ||
      (firstName.length >= 3 && normalized.includes(firstName))
    );
  });
};

const buildOfficerFromLine = (
  line: string,
  roleCategory: 'eo' | 'troubleshooter',
  index: number,
  personnelList: PersonnelMember[]
): DutyOfficer | null => {
  const cleanedLine = line.replace(/^\s*\d+[.)]\s*/, '').trim();
  if (!cleanedLine) return null;

  const matched = matchPersonnel(cleanedLine, personnelList);
  const extractedPhone = extractPhoneFromText(cleanedLine);
  const posMatch = cleanedLine.match(/(พชง\.?|ชชง\.?)/);

  let name = matched ? matched.name : cleanedLine
    .replace(/\(?(พชง\.?|ชชง\.?)\)?/g, '')
    .replace(/0\d{1,2}[-\s]?\d{3}[-\s]?\d{3,4}|0\d{8,9}/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!name || name.length < 2) return null;

  const posRaw = matched?.position || (posMatch ? (posMatch[1].endsWith('.') ? posMatch[1] : `${posMatch[1]}.`) : roleCategory === 'eo' ? 'พชง.' : 'ชชง.');
  const phone = extractedPhone || matched?.phone || '';

  return {
    id: roleCategory === 'eo' ? `eo-paste-${Date.now()}` : `ts-paste-${index + 1}-${Date.now()}`,
    name,
    position: posRaw,
    positionFull: matched?.positionFull || (posRaw.includes('พชง') ? 'พนักงานช่าง' : 'ช่างชำนาญการ'),
    roleCategory,
    roleTitle: roleCategory === 'eo' ? 'พนักงานสั่งงานแก้กระแสไฟฟ้าขัดข้อง E/O' : 'พนักงานแก้ไฟฟ้าขัดข้อง',
    vehiclePlate: roleCategory === 'troubleshooter' ? 'รถแก้กระแสไฟฟ้าขัดข้อง' : undefined,
    phone,
    rawPhone: phone.replace(/[^0-9]/g, ''),
    status: 'on_duty'
  };
};

/**
 * Parses a pasted LINE shift message (Thai PEA Fang format) into structured shift fields.
 */
export function parseLineMessageToShift(
  rawText: string,
  personnelList: PersonnelMember[]
): ParsedLineShiftResult {
  const result: ParsedLineShiftResult = { matchedFields: [] };
  if (!rawText || !rawText.trim()) return result;

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Parse Date
  const fullText = lines.join('\n');
  const dayMatch = fullText.match(/ที่\s*(\d{1,2})/);
  const monthMatch = THAI_MONTHS.find((m) => fullText.includes(m));
  const yearMatch = fullText.match(/(?:พ\.ศ\.?\s*)?(25\d{2})/);

  if (dayMatch) {
    result.dayNumber = Math.min(31, Math.max(1, parseInt(dayMatch[1], 10)));
  }
  if (monthMatch) {
    result.month = monthMatch;
  }
  if (yearMatch) {
    result.yearBE = parseInt(yearMatch[1], 10);
  }

  if (result.dayNumber && result.month && result.yearBE) {
    result.dayOfWeek = calculateThaiDayOfWeek(result.dayNumber, result.month, result.yearBE);
    result.matchedFields.push('วันที่');
  } else {
    const foundDay = THAI_DAYS.find((d) => fullText.includes(`วัน${d}`) || fullText.includes(`วัน ${d}`));
    if (foundDay) {
      result.dayOfWeek = foundDay;
      result.matchedFields.push('วันในสัปดาห์');
    }
  }

  // 2. Parse Shift Time
  const timeMatch = fullText.match(/(\d{1,2}[.:]\d{2})\s*[-–]\s*(\d{1,2}[.:]\d{2})/);
  if (timeMatch) {
    const start = timeMatch[1].replace(':', '.');
    const end = timeMatch[2].replace(':', '.');
    result.timeRange = `${start} - ${end} น.`;
    if (start.startsWith('00')) {
      result.shiftName = 'กะ 1 (00.30 - 08.30 น.)';
    } else if (start.startsWith('08')) {
      result.shiftName = 'กะ 2 (08.30 - 16.30 น.)';
    } else if (start.startsWith('16')) {
      result.shiftName = 'กะ 3 (16.30 - 00.30 น.)';
    } else {
      result.shiftName = `กะ ${result.timeRange}`;
    }
    result.matchedFields.push('เวลา/กะ');
  }

  // 3. Parse E/O and Troubleshooters by section scanning
  let section: 'none' | 'ts' | 'eo' = 'none';
  const tsLines: string[] = [];
  let eoLine = '';

  for (const line of lines) {
    if (line.includes('เบอร์โทรศัพท์ติดต่อ') || line.includes('เบอร์สำนักงาน')) {
      const ph = extractPhoneFromText(line);
      if (ph) {
        result.mainPhone = ph;
        result.matchedFields.push('เบอร์สำนักงาน');
      }
      section = 'none';
      continue;
    }
    if (line.includes('Contact Center') || line.includes('1129') || line.includes('ระบบตารางเวร')) {
      section = 'none';
      continue;
    }
    if (line.includes('สั่งงาน') || line.includes('ผู้สั่งการ') || /\bE\/O\b/i.test(line)) {
      // Check if name is on same line after E/O
      const afterEo = line.replace(/^.*E\/O\s*[:\-]?\s*/i, '').trim();
      if (afterEo && !line.includes('พนักงานสั่งงาน') && (matchPersonnel(afterEo, personnelList) || extractPhoneFromText(afterEo))) {
        eoLine = afterEo;
      } else {
        section = 'eo';
      }
      continue;
    }
    if (line.includes('พนักงานแก้ไฟฟ้าขัดข้อง') || line.includes('ช่างแก้ไฟ')) {
      section = 'ts';
      continue;
    }

    if (section === 'eo' && !eoLine) {
      eoLine = line;
      section = 'none';
    } else if (section === 'ts') {
      tsLines.push(line);
    } else if (/^\d+[.)]\s*/.test(line) && tsLines.length < 5) {
      tsLines.push(line);
    }
  }

  if (eoLine) {
    const eo = buildOfficerFromLine(eoLine, 'eo', 0, personnelList);
    if (eo) {
      result.eoOfficer = eo;
      result.matchedFields.push('ผู้สั่งการ E/O');
    }
  }

  if (tsLines.length > 0) {
    const parsedTs: DutyOfficer[] = [];
    tsLines.forEach((l, i) => {
      const officer = buildOfficerFromLine(l, 'troubleshooter', i, personnelList);
      if (officer) parsedTs.push(officer);
    });
    if (parsedTs.length > 0) {
      result.troubleshooters = parsedTs;
      result.matchedFields.push(`ช่างแก้ไฟ ${parsedTs.length} นาย`);
    }
  }

  return result;
}

