import { ShiftInfo, DutyOfficer, PersonnelMember } from '../types';
import { DEFAULT_PERSONNEL_DIRECTORY } from '../data/initialData';
import { calculateThaiDayOfWeek, THAI_DAYS, THAI_MONTHS, THAI_MONTHS_SHORT, isRemovedPersonnel } from '../utils/helpers';
import { getActiveSheetId } from '../config/sheetsConfig';

export interface SheetSaveResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  updatedRange: string;
}

const DEFAULT_SHEET_TITLE = 'ตารางเวรแก้ไฟฟ้าขัดข้อง_กฟส_ฝาง';

export const SHEET_HEADERS = [
  'วัน/เดือน/ปี (พ.ศ.)',
  'วันในสัปดาห์',
  'วันที่',
  'เดือน',
  'ปี (พ.ศ.)',
  'ช่วงเวลาเวร',
  'ชื่อกะ',
  'ผู้สั่งการ E/O (ชื่อ-สกุล)',
  'ตำแหน่ง E/O',
  'เบอร์โทร E/O',
  'ชุดแก้ไฟ 1: ชื่อ-สกุล',
  'ชุดแก้ไฟ 1: ทะเบียนรถ',
  'ชุดแก้ไฟ 1: เบอร์โทร',
  'ชุดแก้ไฟ 2: ชื่อ-สกุล',
  'ชุดแก้ไฟ 2: ทะเบียนรถ',
  'ชุดแก้ไฟ 2: เบอร์โทร',
  'ชุดแก้ไฟ 3: ชื่อ-สกุล',
  'ชุดแก้ไฟ 3: ทะเบียนรถ',
  'ชุดแก้ไฟ 3: เบอร์โทร',
  'พื้นที่รับผิดชอบ/หมายเหตุ',
  'สถานะเวร',
  'เวลาที่บันทึกเข้าระบบ (เวลาไทย)'
];

/**
 * Formats current timestamp in Thailand Bangkok timezone (GMT+7)
 */
export const getBangkokTimestamp = (date: Date = new Date()): string => {
  try {
    const formatter = new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    return `${formatter.format(date)} น.`;
  } catch (e) {
    return `${date.toLocaleString('th-TH')} น.`;
  }
};

/**
 * Creates a brand new spreadsheet with pre-formatted headers in the user's Google Drive.
 */
export const createNewShiftSpreadsheet = async (
  accessToken: string,
  title: string = DEFAULT_SHEET_TITLE
): Promise<{ id: string; url: string }> => {
  const response = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      properties: {
        title,
        locale: 'th_TH',
        timeZone: 'Asia/Bangkok'
      },
      sheets: [
        {
          properties: {
            title: 'ประวัติการเข้าเวร',
            gridProperties: {
              frozenRowCount: 1
            }
          }
        }
      ]
    })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || 'ไม่สามารถสร้าง Google Sheet ใหม่ได้');
  }

  const sheetData = await response.json();
  const spreadsheetId = sheetData.spreadsheetId;
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

  // Write headers to row 1
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/ประวัติการเข้าเวร!A1:V1?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        range: 'ประวัติการเข้าเวร!A1:V1',
        majorDimension: 'ROWS',
        values: [SHEET_HEADERS]
      })
    }
  );

  return { id: spreadsheetId, url: spreadsheetUrl };
};

/**
 * Appends a shift row to the designated Google Spreadsheet
 */
export const appendShiftToSheet = async (
  accessToken: string,
  spreadsheetId: string,
  shift: ShiftInfo
): Promise<SheetSaveResult> => {
  const cleanDayOfWeek = shift.dayOfWeek.startsWith('วัน') ? shift.dayOfWeek : `วัน${shift.dayOfWeek}`;
  const dateFormatted = `${shift.dayNumber} ${shift.month} ${shift.yearBE}`;
  const nowStr = getBangkokTimestamp();

  const ts1 = shift.troubleshooters[0];
  const ts2 = shift.troubleshooters[1];
  const ts3 = shift.troubleshooters[2];

  const shiftStatusMap: Record<string, string> = {
    available: 'พร้อมปฏิบัติงาน',
    on_duty: 'ประจำการ',
    dispatched: 'ออกปฏิบัติงานนอกสถานที่',
    break: 'พักเบรก'
  };

  const rowValues = [
    dateFormatted,
    cleanDayOfWeek,
    String(shift.dayNumber),
    shift.month,
    String(shift.yearBE),
    shift.timeRange,
    shift.shiftName || shift.timeRange,
    shift.eoOfficer.name,
    shift.eoOfficer.position || shift.eoOfficer.positionFull || 'พนักงานช่าง',
    shift.eoOfficer.phone,
    ts1 ? `${ts1.name} (${ts1.position || 'ช่าง'})` : '-',
    ts1 && ts1.vehiclePlate && isVehicleString(ts1.vehiclePlate) && !ts1.vehiclePlate.includes('คันที่') ? ts1.vehiclePlate : 'รถแก้กระแสไฟฟ้าขัดข้อง',
    ts1 ? ts1.phone : '-',
    ts2 ? `${ts2.name} (${ts2.position || 'ช่าง'})` : '-',
    ts2 && ts2.vehiclePlate && isVehicleString(ts2.vehiclePlate) && !ts2.vehiclePlate.includes('คันที่') ? ts2.vehiclePlate : 'รถแก้กระแสไฟฟ้าขัดข้อง',
    ts2 ? ts2.phone : '-',
    ts3 ? `${ts3.name} (${ts3.position || 'ช่าง'})` : '-',
    ts3 && ts3.vehiclePlate && isVehicleString(ts3.vehiclePlate) && !ts3.vehiclePlate.includes('คันที่') ? ts3.vehiclePlate : 'รถแก้กระแสไฟฟ้าขัดข้อง',
    ts3 ? ts3.phone : '-',
    shift.note || 'กฟส.ฝาง (ครอบคลุม อ.ฝาง, อ.แม่อาย, อ.เวียงแหง)',
    shiftStatusMap[shift.eoOfficer.status] || shift.eoOfficer.status || 'ประจำการ',
    nowStr
  ];

  // Try appending with RAW
  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;

  const response = await fetch(appendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      range: 'A1',
      majorDimension: 'ROWS',
      values: [rowValues]
    })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || 'ไม่สามารถบันทึกข้อมูลลง Google Sheet ได้');
  }

  const resultData = await response.json();

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    updatedRange: resultData.updates?.updatedRange || 'A:S'
  };
};

/**
 * Checks if spreadsheet is accessible and readable
 */
export const verifySpreadsheetAccess = async (
  accessToken: string,
  spreadsheetId: string
): Promise<{ title: string; sheetNames: string[] }> => {
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=properties.title,sheets.properties.title`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    }
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || 'ไม่พบหรือไม่มีสิทธิ์เข้าถึง Google Sheet นี้');
  }

  const data = await response.json();
  const title = data.properties?.title || 'Google Sheet';
  const sheetNames = (data.sheets || []).map((s: any) => s.properties?.title as string);

  return { title, sheetNames };
};

/**
 * Appends shift data via Google Apps Script Webhook URL without requiring any Google login for users
 */
export const appendShiftViaWebhook = async (
  webhookUrl: string,
  shift: ShiftInfo
): Promise<{ success: boolean; message?: string }> => {
  const cleanDayOfWeek = shift.dayOfWeek.startsWith('วัน') ? shift.dayOfWeek : `วัน${shift.dayOfWeek}`;
  const dateFormatted = `${shift.dayNumber} ${shift.month} ${shift.yearBE}`;
  const nowStr = getBangkokTimestamp();

  const ts1 = shift.troubleshooters[0];
  const ts2 = shift.troubleshooters[1];
  const ts3 = shift.troubleshooters[2];

  const shiftStatusMap: Record<string, string> = {
    available: 'พร้อมปฏิบัติงาน',
    on_duty: 'ประจำการ',
    dispatched: 'ออกปฏิบัติงานนอกสถานที่',
    break: 'พักเบรก'
  };

  const statusText = shiftStatusMap[shift.eoOfficer.status] || shift.eoOfficer.status || 'ประจำการ';

  const ts1Veh = ts1?.vehiclePlate && isVehicleString(ts1.vehiclePlate) && !ts1.vehiclePlate.includes('คันที่') ? ts1.vehiclePlate : 'รถแก้กระแสไฟฟ้าขัดข้อง';
  const ts2Veh = ts2?.vehiclePlate && isVehicleString(ts2.vehiclePlate) && !ts2.vehiclePlate.includes('คันที่') ? ts2.vehiclePlate : ts1Veh;
  const ts3Veh = ts3?.vehiclePlate && isVehicleString(ts3.vehiclePlate) && !ts3.vehiclePlate.includes('คันที่') ? ts3.vehiclePlate : ts1Veh;

  // Strict 22 columns aligned 1:1 with Google Sheet
  const rowValues = [
    dateFormatted,                                                              // 0: วัน/เดือน/ปี (พ.ศ.)
    cleanDayOfWeek,                                                             // 1: วันในสัปดาห์
    String(shift.dayNumber),                                                    // 2: วันที่
    shift.month,                                                                // 3: เดือน
    String(shift.yearBE),                                                       // 4: ปี (พ.ศ.)
    shift.timeRange,                                                            // 5: ช่วงเวลาเวร
    shift.shiftName || shift.timeRange,                                         // 6: ชื่อกะ
    shift.eoOfficer.name,                                                       // 7: ผู้สั่งการ E/O (ชื่อ-สกุล)
    shift.eoOfficer.position || shift.eoOfficer.positionFull || 'พนักงานช่าง',  // 8: ตำแหน่ง E/O
    shift.eoOfficer.phone,                                                      // 9: เบอร์โทร E/O
    ts1 ? `${ts1.name} (${ts1.position || 'ช่าง'})` : '-',                      // 10: ชุดแก้ไฟ 1: ชื่อ-สกุล
    ts1Veh,                                                                     // 11: ชุดแก้ไฟ 1: ทะเบียนรถ
    ts1 ? ts1.phone : '-',                                                      // 12: ชุดแก้ไฟ 1: เบอร์โทร
    ts2 ? `${ts2.name} (${ts2.position || 'ช่าง'})` : '-',                      // 13: ชุดแก้ไฟ 2: ชื่อ-สกุล
    ts2Veh,                                                                     // 14: ชุดแก้ไฟ 2: ทะเบียนรถ
    ts2 ? ts2.phone : '-',                                                      // 15: ชุดแก้ไฟ 2: เบอร์โทร
    ts3 ? `${ts3.name} (${ts3.position || 'ช่าง'})` : '-',                      // 16: ชุดแก้ไฟ 3: ชื่อ-สกุล
    ts3Veh,                                                                     // 17: ชุดแก้ไฟ 3: ทะเบียนรถ
    ts3 ? ts3.phone : '-',                                                      // 18: ชุดแก้ไฟ 3: เบอร์โทร
    shift.note || 'กฟส.ฝาง (ครอบคลุม อ.ฝาง, อ.แม่อาย, อ.เวียงแหง)',            // 19: พื้นที่รับผิดชอบ/หมายเหตุ
    statusText,                                                                 // 20: สถานะเวร
    nowStr                                                                      // 21: เวลาที่บันทึกเข้าระบบ (เวลาไทย)
  ];

  const payload = {
    formattedDateBE: dateFormatted,
    dayOfWeek: cleanDayOfWeek,
    dayNumber: String(shift.dayNumber),
    month: shift.month,
    yearBE: String(shift.yearBE),
    period: shift.timeRange,
    shiftName: shift.shiftName || shift.timeRange,
    eoName: shift.eoOfficer.name,
    eoPosition: shift.eoOfficer.position || shift.eoOfficer.positionFull || 'พนักงานช่าง',
    eoPhone: shift.eoOfficer.phone,
    team1Name: ts1 ? `${ts1.name} (${ts1.position || 'ช่าง'})` : '-',
    team1Vehicle: ts1Veh,
    team1Phone: ts1 ? ts1.phone : '-',
    team2Name: ts2 ? `${ts2.name} (${ts2.position || 'ช่าง'})` : '-',
    team2Vehicle: ts2Veh,
    team2Phone: ts2 ? ts2.phone : '-',
    team3Name: ts3 ? `${ts3.name} (${ts3.position || 'ช่าง'})` : '-',
    team3Vehicle: ts3Veh,
    team3Phone: ts3 ? ts3.phone : '-',
    notes: shift.note || 'กฟส.ฝาง (ครอบคลุม อ.ฝาง, อ.แม่อาย, อ.เวียงแหง)',
    status: statusText,
    eoStatus: statusText,
    savedAt: nowStr,
    rowValues: rowValues,
    values: rowValues
  };

  try {
    await fetch(webhookUrl.trim(), {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload)
    });

    return {
      success: true,
      message: 'ส่งข้อมูลบันทึกลง Google Sheet สำเร็จเรียบร้อย'
    };
  } catch (error: any) {
    console.error('Webhook save error:', error);
    throw new Error(error?.message || 'ส่งข้อมูลผ่าน Webhook ไม่สำเร็จ โปรดตรวจสอบ Webhook URL');
  }
};

/**
 * Helper to get active personnel list from localStorage or defaults
 */
const getPersonnelList = (): PersonnelMember[] => {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem('pea_fang_personnel_directory');
      if (saved) {
        const parsed: PersonnelMember[] = JSON.parse(saved);
        return parsed.filter((m) => !isRemovedPersonnel(m.name));
      }
    } catch {}
  }
  return DEFAULT_PERSONNEL_DIRECTORY.filter((m) => !isRemovedPersonnel(m.name));
};

/**
 * Helper to match an officer name from personnel directory
 */
const findOfficerInDirectory = (text: string): PersonnelMember | null => {
  if (!text || isRemovedPersonnel(text)) return null;
  const list = getPersonnelList();
  const clean = text
    .replace(/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)\s*/, '')
    .replace(/\(.*?\)/g, '')
    .trim();
  if (!clean || clean === '-' || isRemovedPersonnel(clean)) return null;

  // Exact match without titles
  const exact = list.find((member) => {
    const mClean = member.name.replace(/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)\s*/, '').trim();
    return mClean === clean || member.name.trim() === text.trim();
  });
  if (exact) return exact;

  // Substring match
  const sub = list.find((member) => {
    const mClean = member.name.replace(/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)\s*/, '').trim();
    return (mClean.length >= 3 && clean.includes(mClean)) || (clean.length >= 3 && mClean.includes(clean));
  });
  if (sub) return sub;

  // First name match
  const firstName = clean.split(/\s+/)[0];
  if (firstName && firstName.length >= 3) {
    const fnMatch = list.find((member) => {
      const mClean = member.name.replace(/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)\s*/, '').trim();
      const mFn = mClean.split(/\s+/)[0];
      return mFn === firstName;
    });
    if (fnMatch) return fnMatch;
  }

  return null;
};

/**
 * Checks if string is a phone number
 */
const isPhoneString = (str: string): boolean => {
  if (!str) return false;
  const trimmed = str.trim();
  // Any string with Thai characters is NOT a phone number
  if (/[ก-ฮ]/.test(trimmed)) return false;
  const digits = trimmed.replace(/[^0-9]/g, '');
  return digits.length >= 8 && digits.startsWith('0');
};

/**
 * Checks if string represents a shift/officer status
 */
export const isStatusString = (str: string): boolean => {
  if (!str) return false;
  const trimmed = str.trim();
  if (!trimmed || trimmed === '-') return false;
  const statusKeywords = [
    'ประจำการ',
    'พร้อมปฏิบัติงาน',
    'ออกปฏิบัติงานนอกสถานที่',
    'ออกปฏิบัติงานนอกพื้นที่',
    'พักเบรก',
    'พักเวร',
    'สแตนด์บาย',
    'ว่าง',
    'ลา',
    'พร้อม',
    'ปกติ',
    'on_duty',
    'available',
    'dispatched',
    'break'
  ];
  return statusKeywords.some((kw) => trimmed === kw || trimmed.toLowerCase() === kw.toLowerCase());
};

/**
 * Checks if string represents a vehicle / car plate
 */
export const isVehicleString = (str: string): boolean => {
  if (!str) return false;
  const trimmed = str.trim();
  if (!trimmed || trimmed === '-') return false;
  // If it's a status or phone, it is NOT a vehicle
  if (isStatusString(trimmed) || isPhoneString(trimmed)) return false;
  // If it starts with personal title or matches directory, it is a person, NOT a vehicle
  if (/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)/.test(trimmed)) return false;
  if (/\((พชง\.|ชชง\.|ช่าง|พนักงานช่าง)\)/.test(trimmed)) return false;
  if (findOfficerInDirectory(trimmed)) return false;

  return (
    trimmed.startsWith('รถ') ||
    trimmed.includes('คันที่') ||
    trimmed.includes('ทะเบียน') ||
    /^[ก-ฮ0-9]{1,3}-[0-9]{1,4}/.test(trimmed) ||
    /^[ก-ฮ]{2}\s*[0-9]{1,4}/.test(trimmed)
  );
};

/**
 * Checks if string is a person's name
 */
export const isPersonString = (str: string): boolean => {
  if (!str) return false;
  const trimmed = str.trim();
  if (!trimmed || trimmed === '-' || isStatusString(trimmed) || isPhoneString(trimmed) || isVehicleString(trimmed)) {
    return false;
  }
  if (/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)/.test(trimmed)) return true;
  if (/\((พชง\.|ชชง\.|ช่าง|พนักงานช่าง)\)/.test(trimmed)) return true;
  if (findOfficerInDirectory(trimmed)) return true;
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2 && !/[0-9]/.test(trimmed) && !trimmed.startsWith('รถ') && !trimmed.includes('กฟส.')) {
    return true;
  }
  return false;
};

/**
 * Checks if string is a location or general note
 */
export const isNoteString = (str: string): boolean => {
  if (!str) return false;
  const trimmed = str.trim();
  if (isStatusString(trimmed) || isPhoneString(trimmed)) return false;
  if (findOfficerInDirectory(trimmed)) return false;
  if (/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)/.test(trimmed)) return false;
  if (/\((พชง\.|ชชง\.|ช่าง|พนักงานช่าง)\)/.test(trimmed)) return false;
  return (
    trimmed.includes('กฟส.') ||
    trimmed.includes('ครอบคลุม') ||
    trimmed.includes('หมายเหตุ') ||
    trimmed.includes('เวลาที่บันทึก') ||
    trimmed.includes('บันทึกเข้าระบบ') ||
    (trimmed.includes('น.') && trimmed.length > 20) ||
    trimmed.length > 55
  );
};

/**
 * Extract Date details from cells or headers
 */
const extractDateInfo = (
  row: any[],
  baseShift?: ShiftInfo,
  headers?: any[]
): {
  dayOfWeek: string;
  dayNumber: number;
  month: string;
  yearBE: number;
} => {
  let dayOfWeek = '';
  let dayNumber = NaN;
  let month = '';
  let yearBE = NaN;

  // 1. Check by explicit headers
  if (headers && headers.length > 0) {
    const cleanHeaders = headers.map((h) => String(h || '').trim().toLowerCase());
    
    // dayNumber: matches header containing "วันที่" or "day" (NOT "วันในสัปดาห์" and NOT "วัน/เดือน/ปี")
    const dayNumCol = cleanHeaders.findIndex(
      (h) => (h === 'วันที่' || h === 'day' || h.includes('วันที่')) && !h.includes('สัปดาห์') && !h.includes('/')
    );
    // dayOfWeek: matches header containing "วันในสัปดาห์" or "วัน" (NOT "วันที่" and NOT "วัน/เดือน/ปี")
    const dayOfWeekCol = cleanHeaders.findIndex(
      (h) => (h.includes('วันในสัปดาห์') || h === 'วัน' || h === 'weekday') && !h.includes('ที่') && !h.includes('/')
    );
    // month: matches header containing "เดือน" or "month" (NOT "วัน/เดือน/ปี")
    const monthCol = cleanHeaders.findIndex(
      (h) => (h === 'เดือน' || h === 'month' || h.includes('เดือน')) && !h.includes('/')
    );
    // year: matches header containing "ปี" (NOT "วัน/เดือน/ปี" and NOT "วันที่")
    const yearCol = cleanHeaders.findIndex(
      (h) => (h.includes('ปี') || h === 'year') && !h.includes('/') && !h.includes('วัน') && !h.includes('เดือน')
    );

    if (dayOfWeekCol >= 0 && row[dayOfWeekCol] !== undefined && row[dayOfWeekCol] !== null && String(row[dayOfWeekCol]).trim()) {
      dayOfWeek = String(row[dayOfWeekCol]).trim().replace(/^วัน/, '');
    }
    if (dayNumCol >= 0 && row[dayNumCol] !== undefined && row[dayNumCol] !== null) {
      const parsedD = parseInt(String(row[dayNumCol]).replace(/[^0-9]/g, ''), 10);
      if (!isNaN(parsedD) && parsedD >= 1 && parsedD <= 31) {
        dayNumber = parsedD;
      }
    }
    if (monthCol >= 0 && row[monthCol] !== undefined && row[monthCol] !== null) {
      const mStr = String(row[monthCol]).trim();
      const matchedM =
        THAI_MONTHS.find((m) => m === mStr) ||
        THAI_MONTHS[THAI_MONTHS_SHORT.indexOf(mStr)] ||
        THAI_MONTHS.find((m) => mStr.includes(m)) ||
        THAI_MONTHS[THAI_MONTHS_SHORT.findIndex((s) => s && mStr.includes(s))];
      if (matchedM) month = matchedM;
    }
    if (yearCol >= 0 && row[yearCol] !== undefined && row[yearCol] !== null) {
      let parsedY = parseInt(String(row[yearCol]).replace(/[^0-9]/g, ''), 10);
      if (!isNaN(parsedY)) {
        if (parsedY < 2500 && parsedY > 1900) parsedY += 543;
        if (parsedY >= 2500) yearBE = parsedY;
      }
    }
  }

  // 2. Check standard discrete positional columns: row[1]=dayOfWeek, row[2]=dayNumber, row[3]=month, row[4]=year
  if (isNaN(dayNumber) || !month || isNaN(yearBE) || !dayOfWeek) {
    if (row.length > 1 && row[1] !== undefined && row[1] !== null && !dayOfWeek) {
      const r1 = String(row[1]).trim().replace(/^วัน/, '');
      if (THAI_DAYS.includes(r1)) dayOfWeek = r1;
    }
    if (row.length > 2 && row[2] !== undefined && row[2] !== null && isNaN(dayNumber)) {
      const r2 = parseInt(String(row[2]).replace(/[^0-9]/g, ''), 10);
      if (!isNaN(r2) && r2 >= 1 && r2 <= 31) dayNumber = r2;
    }
    if (row.length > 3 && row[3] !== undefined && row[3] !== null && !month) {
      const r3 = String(row[3]).trim();
      const mMatch =
        THAI_MONTHS.find((m) => m === r3) ||
        THAI_MONTHS[THAI_MONTHS_SHORT.indexOf(r3)] ||
        THAI_MONTHS.find((m) => r3.includes(m)) ||
        THAI_MONTHS[THAI_MONTHS_SHORT.findIndex((s) => s && r3.includes(s))];
      if (mMatch) month = mMatch;
    }
    if (row.length > 4 && row[4] !== undefined && row[4] !== null && isNaN(yearBE)) {
      let r4 = parseInt(String(row[4]).replace(/[^0-9]/g, ''), 10);
      if (!isNaN(r4)) {
        if (r4 < 2500 && r4 > 1900) r4 += 543;
        if (r4 >= 2500) yearBE = r4;
      }
    }
  }

  // 3. Check combined date cell in row[0] (e.g. "18 สิงหาคม 2569", "18/8/2569", "2026-08-18", "Date(2026,7,18)")
  if (isNaN(dayNumber) || !month || isNaN(yearBE)) {
    const rawVal = row[0];
    const dateCellStr = String(rawVal || '').trim();

    // Check if it's GViz "Date(2026,7,18)" format
    const gvizDateMatch = dateCellStr.match(/Date\((\d+),\s*(\d+),\s*(\d+)\)/);
    if (gvizDateMatch) {
      const y = parseInt(gvizDateMatch[1], 10);
      const mZeroIndexed = parseInt(gvizDateMatch[2], 10);
      const d = parseInt(gvizDateMatch[3], 10);
      dayNumber = d;
      month = THAI_MONTHS[mZeroIndexed] || 'สิงหาคม';
      yearBE = y < 2500 ? y + 543 : y;
    }

    // Check if it has Thai month name in string
    if (isNaN(dayNumber) || !month || isNaN(yearBE)) {
      for (let mIdx = 0; mIdx < THAI_MONTHS.length; mIdx++) {
        const mName = THAI_MONTHS[mIdx];
        const mShort = THAI_MONTHS_SHORT[mIdx];
        if (dateCellStr.includes(mName) || dateCellStr.includes(mShort)) {
          if (!month) month = mName;
          const nums = dateCellStr.match(/\d+/g);
          if (nums && nums.length >= 1 && isNaN(dayNumber)) {
            const d = parseInt(nums[0], 10);
            if (d >= 1 && d <= 31) dayNumber = d;
          }
          if (nums && nums.length >= 2 && isNaN(yearBE)) {
            let yr = parseInt(nums[nums.length - 1], 10);
            if (yr < 2500 && yr > 1900) yr += 543;
            if (yr >= 2500) yearBE = yr;
          }
          break;
        }
      }
    }

    // Check slash/dash/dot date like "18/08/2569" or "2026-08-18" or "18/8/2026"
    if (isNaN(dayNumber) || !month || isNaN(yearBE)) {
      const parts = dateCellStr.split(/[\/\-\.]/);
      if (parts.length === 3) {
        const p0 = parseInt(parts[0], 10);
        const p1 = parseInt(parts[1], 10);
        const p2 = parseInt(parts[2], 10);

        if (p0 > 1900) {
          // YYYY-MM-DD
          yearBE = p0 < 2500 ? p0 + 543 : p0;
          if (p1 >= 1 && p1 <= 12) month = THAI_MONTHS[p1 - 1];
          if (p2 >= 1 && p2 <= 31) dayNumber = p2;
        } else {
          // DD/MM/YYYY
          if (p0 >= 1 && p0 <= 31) dayNumber = p0;
          if (p1 >= 1 && p1 <= 12) month = THAI_MONTHS[p1 - 1];
          if (p2 > 0) {
            yearBE = p2 < 2500 && p2 > 1900 ? p2 + 543 : p2 >= 2500 ? p2 : 2569;
          }
        }
      }
    }
  }

  // Fallbacks
  if (isNaN(dayNumber) || dayNumber < 1 || dayNumber > 31) {
    dayNumber = baseShift?.dayNumber || 1;
  }
  if (!month || !THAI_MONTHS.includes(month)) {
    month = baseShift?.month || 'สิงหาคม';
  }
  if (isNaN(yearBE) || yearBE < 2500) {
    yearBE = baseShift?.yearBE || 2569;
  }
  if (!dayOfWeek || !THAI_DAYS.includes(dayOfWeek)) {
    dayOfWeek = calculateThaiDayOfWeek(dayNumber, month, yearBE);
  }

  return { dayOfWeek, dayNumber, month, yearBE };
};

/**
 * Extract Shift Time & Name
 */
const extractShiftTime = (
  row: any[],
  baseShift?: ShiftInfo,
  headers?: any[]
): { timeRange: string; shiftName: string } => {
  let timeRange = '';
  let shiftName = '';

  if (headers && headers.length > 0) {
    const cleanHeaders = headers.map((h) => String(h || '').trim().toLowerCase());
    const periodCol = cleanHeaders.findIndex((h) => h.includes('ช่วงเวลา') || h.includes('period'));
    const shiftNameCol = cleanHeaders.findIndex((h) => h.includes('ชื่อกะ') || h === 'กะ');

    if (periodCol >= 0 && row[periodCol]) timeRange = String(row[periodCol]).trim();
    if (shiftNameCol >= 0 && row[shiftNameCol]) shiftName = String(row[shiftNameCol]).trim();
  }

  if (!timeRange) {
    for (let i = 1; i <= 6 && i < row.length; i++) {
      const val = String(row[i] || '').trim();
      if (val.includes('00.30') || val.includes('08.30') || val.includes('16.30') || val.includes('24 ชม.')) {
        timeRange = val.includes('น.') ? val : `${val} น.`;
        break;
      }
    }
  }

  if (!timeRange) {
    timeRange = String(row[5] || baseShift?.timeRange || '16.30 - 00.30 น.').trim();
  }

  if (!shiftName) {
    const r6 = String(row[6] || '').trim();
    if (r6 && r6.includes('กะ')) {
      shiftName = r6;
    } else if (timeRange.includes('00.30 - 08.30')) {
      shiftName = 'กะ 1 00.30 - 08.30 น.';
    } else if (timeRange.includes('08.30 - 16.30')) {
      shiftName = 'กะ 2 08.30 - 16.30 น.';
    } else if (timeRange.includes('16.30 - 00.30')) {
      shiftName = 'กะ 3 16.30 - 00.30 น.';
    } else {
      shiftName = baseShift?.shiftName || `กะ ${timeRange}`;
    }
  }

  return { timeRange, shiftName };
};

/**
 * Extract EO Officer
 */
const extractEoOfficer = (
  row: any[],
  baseShift?: ShiftInfo,
  headers?: any[]
): DutyOfficer => {
  let eoName = '';
  let eoPos = '';
  let eoPhone = '';
  let eoStatusRaw = '';

  // 1. By Header Mapping
  if (headers && headers.length > 0) {
    const cleanHeaders = headers.map((h) => String(h || '').trim().toLowerCase());
    const eoNameCol = cleanHeaders.findIndex(
      (h) =>
        (h.includes('ผู้สั่งการ') || h.includes('e/o') || h.includes('eo')) &&
        (h.includes('ชื่อ') || (!h.includes('ตำแหน่ง') && !h.includes('เบอร์') && !h.includes('โทร') && !h.includes('สถานะ') && !h.includes('รถ')))
    );
    const eoPosCol = cleanHeaders.findIndex(
      (h) => (h.includes('ผู้สั่งการ') || h.includes('e/o') || h.includes('eo')) && h.includes('ตำแหน่ง')
    );
    const eoPhoneCol = cleanHeaders.findIndex(
      (h) => (h.includes('ผู้สั่งการ') || h.includes('e/o') || h.includes('eo')) && (h.includes('เบอร์') || h.includes('โทร'))
    );
    const eoStatusCol = cleanHeaders.findIndex(
      (h) => (h.includes('ผู้สั่งการ') || h.includes('e/o') || h.includes('eo') || h.includes('สถานะ')) && h.includes('สถานะ')
    );

    if (eoNameCol >= 0 && row[eoNameCol] !== undefined && row[eoNameCol] !== null) {
      const v = String(row[eoNameCol]).trim();
      if (v && v !== '-' && !isNoteString(v) && !isVehicleString(v) && !isStatusString(v)) eoName = v;
    }
    if (eoPosCol >= 0 && row[eoPosCol] !== undefined && row[eoPosCol] !== null) {
      const v = String(row[eoPosCol]).trim();
      if (v && v !== '-') eoPos = v;
    }
    if (eoPhoneCol >= 0 && row[eoPhoneCol] !== undefined && row[eoPhoneCol] !== null) {
      const v = String(row[eoPhoneCol]).trim();
      if (v && v !== '-') eoPhone = v;
    }
    if (eoStatusCol >= 0 && row[eoStatusCol] !== undefined && row[eoStatusCol] !== null) {
      const v = String(row[eoStatusCol]).trim();
      if (v && v !== '-' && isStatusString(v)) eoStatusRaw = v;
    }
  }

  // 2. By Standard Positional Columns (Col 7: Name, 8: Pos, 9: Phone)
  if (!eoName && row.length > 7 && row[7] !== undefined && row[7] !== null) {
    const r7 = String(row[7]).trim();
    if (r7 && r7 !== '-' && !isVehicleString(r7) && !isNoteString(r7) && !isStatusString(r7)) {
      eoName = r7;
      if (!eoPos && row.length > 8 && row[8]) eoPos = String(row[8]).trim();
      if (!eoPhone && row.length > 9 && row[9]) eoPhone = String(row[9]).trim();
    }
  }

  // 3. Status checks: Check col 20 (standard) or col 10 (if shifted) or any cell
  if (!eoStatusRaw && row.length > 20 && isStatusString(String(row[20] || ''))) {
    eoStatusRaw = String(row[20]).trim();
  }
  if (!eoStatusRaw && row.length > 10 && isStatusString(String(row[10] || ''))) {
    eoStatusRaw = String(row[10]).trim();
  }
  if (!eoStatusRaw) {
    for (let i = row.length - 1; i >= 0; i--) {
      const v = String(row[i] || '').trim();
      if (isStatusString(v)) {
        eoStatusRaw = v;
        break;
      }
    }
  }

  // 4. Fallback scan cells 6 to 11 if still no EO name
  if (!eoName) {
    for (let i = 6; i < Math.min(row.length, 12); i++) {
      const val = String(row[i] || '').trim();
      if (!val || val === '-' || isVehicleString(val) || isNoteString(val) || isPhoneString(val) || isStatusString(val)) continue;
      // If it looks like a person name or has title
      if (/^(นาย|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ร\.ต\.)/.test(val) || findOfficerInDirectory(val)) {
        eoName = val;
        // Check adjacent cell for phone
        if (i + 1 < row.length && isPhoneString(String(row[i + 1] || ''))) eoPhone = String(row[i + 1]).trim();
        if (i + 2 < row.length && isPhoneString(String(row[i + 2] || ''))) eoPhone = String(row[i + 2]).trim();
        break;
      }
    }
  }

  // Strip embedded position like "ว่าที่ ร.ต.วัฒนพงศ์ ชมภูคำ (พชง.)"
  const matchPos = eoName.match(/^(.*?)\s*\((.*?)\)$/);
  if (matchPos) {
    eoName = matchPos[1].trim();
    if (!eoPos) eoPos = matchPos[2].trim();
  }

  // Match in directory to fill missing position or phone
  const eoMatch = findOfficerInDirectory(eoName);
  if (eoMatch) {
    eoName = eoMatch.name;
    if (!eoPos || eoPos === '-') eoPos = eoMatch.position;
    if (!isPhoneString(eoPhone)) eoPhone = eoMatch.phone;
  } else {
    eoName = eoName || baseShift?.eoOfficer.name || 'นายณัฐพงค์ อินทร์ไชย';
    if (!isPhoneString(eoPhone)) eoPhone = baseShift?.eoOfficer.phone || '082-9364817';
  }

  if (isRemovedPersonnel(eoName)) {
    eoName = baseShift?.eoOfficer.name || 'นายณัฐพงค์ อินทร์ไชย';
    eoPos = baseShift?.eoOfficer.position || 'พชง.';
    eoPhone = baseShift?.eoOfficer.phone || '082-9364817';
  }

  if (!eoPos || eoPos === '-') eoPos = 'พชง.';
  const eoPosFull = eoPos === 'พชง.' ? 'พนักงานช่าง' : 'ช่างชำนาญการ';

  const reverseStatusMap: Record<string, 'available' | 'on_duty' | 'dispatched' | 'break'> = {
    'พร้อมปฏิบัติงาน': 'available',
    'ประจำการ': 'on_duty',
    'ออกปฏิบัติงานนอกสถานที่': 'dispatched',
    'พักเบรก': 'break'
  };
  const eoStatus = reverseStatusMap[eoStatusRaw] || 'on_duty';

  return {
    id: 'eo-sheet-loaded',
    name: eoName,
    position: eoPos,
    positionFull: eoPosFull,
    roleCategory: 'eo',
    roleTitle: 'ผู้สั่งการ E/O ประจำศูนย์',
    phone: eoPhone,
    rawPhone: eoPhone.replace(/[^0-9]/g, ''),
    status: eoStatus
  };
};

/**
 * Extract Troubleshooter Officers (Linemen) with Vehicle & Phone Mapping
 */
const extractTroubleshooters = (
  row: any[],
  baseShift?: ShiftInfo,
  headers?: any[],
  eoName?: string
): DutyOfficer[] => {
  interface TeamRaw {
    name?: string;
    vehicle?: string;
    phone?: string;
  }

  const rawTeams: TeamRaw[] = [];

  // Check if row[10] contains a status string (e.g. "ประจำการ", "พร้อมปฏิบัติงาน")
  // which indicates that status was inserted at index 10 and columns are shifted!
  const isRowShiftedByStatus = isStatusString(String(row[10] || ''));

  // Approach 1: Check by explicit headers (only if row[10] is not a shifted status)
  if (!isRowShiftedByStatus && headers && headers.length > 0) {
    const cleanHeaders = headers.map((h) => String(h || '').trim().toLowerCase());

    for (let k = 1; k <= 3; k++) {
      const kStr = String(k);
      const nameCol = cleanHeaders.findIndex(
        (h) =>
          (h.includes(`ชุดแก้ไฟ ${kStr}`) ||
            h.includes(`ชุดที่ ${kStr}`) ||
            h.includes(`ชุด ${kStr}`) ||
            h.includes(`ทีม ${kStr}`) ||
            h.includes(`คันที่ ${kStr}`) ||
            h.includes(`ช่าง ${kStr}`) ||
            h.includes(`ช่างคนที่ ${kStr}`) ||
            h.includes(`ทีมที่ ${kStr}`)) &&
          (h.includes('ผู้ปฏิบัติ') || h.includes('ชื่อ') || h.includes('พนักงาน') || (!h.includes('รถ') && !h.includes('ทะเบียน') && !h.includes('โทร') && !h.includes('เบอร์')))
      );
      const vehicleCol = cleanHeaders.findIndex(
        (h) =>
          (h.includes(`ชุดแก้ไฟ ${kStr}`) ||
            h.includes(`ชุดที่ ${kStr}`) ||
            h.includes(`ชุด ${kStr}`) ||
            h.includes(`ทีม ${kStr}`) ||
            h.includes(`คันที่ ${kStr}`) ||
            h.includes(`ช่าง ${kStr}`) ||
            h.includes(`ทีมที่ ${kStr}`)) &&
          (h.includes('รถ') || h.includes('ทะเบียน'))
      );
      const phoneCol = cleanHeaders.findIndex(
        (h) =>
          (h.includes(`ชุดแก้ไฟ ${kStr}`) ||
            h.includes(`ชุดที่ ${kStr}`) ||
            h.includes(`ชุด ${kStr}`) ||
            h.includes(`ทีม ${kStr}`) ||
            h.includes(`คันที่ ${kStr}`) ||
            h.includes(`ช่าง ${kStr}`) ||
            h.includes(`ทีมที่ ${kStr}`)) &&
          (h.includes('เบอร์') || h.includes('โทร'))
      );

      if (nameCol >= 0 || vehicleCol >= 0 || phoneCol >= 0) {
        let nameVal = nameCol >= 0 && row[nameCol] !== undefined && row[nameCol] !== null ? String(row[nameCol]).trim() : '';
        let vehVal = vehicleCol >= 0 && row[vehicleCol] !== undefined && row[vehicleCol] !== null ? String(row[vehicleCol]).trim() : '';
        let phoneVal = phoneCol >= 0 && row[phoneCol] !== undefined && row[phoneCol] !== null ? String(row[phoneCol]).trim() : '';

        // Never accept status string as person name
        if (isStatusString(nameVal)) {
          nameVal = '';
        }

        // Swap if nameVal is accidentally vehicle
        if (isVehicleString(nameVal) && (!vehVal || !isVehicleString(vehVal))) {
          const tmp = vehVal;
          vehVal = nameVal;
          nameVal = tmp;
        }

        // If vehVal is accidentally a person's name, phone number, status, or note — never treat it as a vehicle plate
        if (vehVal && (isPersonString(vehVal) || isPhoneString(vehVal) || isStatusString(vehVal) || isNoteString(vehVal) || !isVehicleString(vehVal))) {
          if (isPersonString(vehVal) && !nameVal) {
            nameVal = vehVal;
          }
          vehVal = '';
        }

        // If phoneVal is accidentally person name
        if (phoneVal && !isPhoneString(phoneVal) && isPersonString(phoneVal)) {
          if (!nameVal) nameVal = phoneVal;
          phoneVal = '';
        }

        if (nameVal && nameVal !== '-' && !isNoteString(nameVal) && !isStatusString(nameVal)) {
          rawTeams.push({ name: nameVal, vehicle: vehVal || undefined, phone: phoneVal || undefined });
        }
      }
    }
  }

  // Approach 2: Standard Positional Columns (Unshifted: Cols 10, 11, 12 | 13, 14, 15 | 16, 17, 18)
  if (!isRowShiftedByStatus && rawTeams.length === 0 && row.length >= 12) {
    const triplets = [
      { nameIdx: 10, vehIdx: 11, phoneIdx: 12 },
      { nameIdx: 13, vehIdx: 14, phoneIdx: 15 },
      { nameIdx: 16, vehIdx: 17, phoneIdx: 18 }
    ];

    for (const trip of triplets) {
      if (trip.nameIdx < row.length) {
        let nVal = String(row[trip.nameIdx] || '').trim();
        let vVal = trip.vehIdx < row.length ? String(row[trip.vehIdx] || '').trim() : '';
        let pVal = trip.phoneIdx < row.length ? String(row[trip.phoneIdx] || '').trim() : '';

        if (isStatusString(nVal)) nVal = '';

        // If vehicle and phone are reversed
        if (isPhoneString(vVal) && !isPhoneString(pVal)) {
          const tmp = vVal;
          vVal = pVal;
          pVal = tmp;
        }

        // Never treat a person's name, phone number, status, or note as a vehicle plate
        if (vVal && (isPersonString(vVal) || isPhoneString(vVal) || isStatusString(vVal) || isNoteString(vVal) || !isVehicleString(vVal))) {
          if (isPersonString(vVal) && !nVal) {
            nVal = vVal;
          }
          vVal = '';
        }

        if (nVal && nVal !== '-' && !isNoteString(nVal) && !isStatusString(nVal)) {
          rawTeams.push({
            name: nVal,
            vehicle: vVal && vVal !== '-' ? vVal : undefined,
            phone: pVal && pVal !== '-' ? pVal : undefined
          });
        }
      }
    }
  }

  // Approach 3: Smart Person & Content Extractor (Handles shifted rows, mixed columns, and unstructured data)
  if (rawTeams.length === 0) {
    const rawPeople: { name: string; position: string; index: number }[] = [];
    const rawPhones: { phone: string; index: number }[] = [];
    const rawVehicles: { vehicle: string; index: number }[] = [];

    // Scan all cells starting from index 10
    for (let i = 10; i < row.length; i++) {
      const val = String(row[i] || '').trim();
      if (!val || val === '-' || isStatusString(val) || isNoteString(val)) continue;

      if (isPersonString(val)) {
        // Exclude EO Officer if name matches
        if (eoName && (val.includes(eoName) || eoName.includes(val))) continue;

        let cleanName = val;
        let pos = 'พชง.';
        const m = val.match(/^(.*?)\s*\((.*?)\)$/);
        if (m) {
          cleanName = m[1].trim();
          pos = m[2].trim();
        }
        const dMatch = findOfficerInDirectory(cleanName);
        if (dMatch) {
          cleanName = dMatch.name;
          pos = dMatch.position;
        }

        if (!rawPeople.some((p) => p.name === cleanName)) {
          rawPeople.push({ name: cleanName, position: pos, index: i });
        }
      } else if (isPhoneString(val)) {
        rawPhones.push({ phone: val, index: i });
      } else if (isVehicleString(val)) {
        rawVehicles.push({ vehicle: val, index: i });
      }
    }

    // Pair up to 3 people with vehicle and phone
    rawPeople.slice(0, 3).forEach((p, idx) => {
      const carNum = idx + 1;
      const dMatch = findOfficerInDirectory(p.name);

      let phone = '';
      if (dMatch && isPhoneString(dMatch.phone)) {
        phone = dMatch.phone;
      }
      if (!phone) {
        const nearPhone = rawPhones.find((ph) => ph.index === p.index + 1 || ph.index === p.index + 2);
        if (nearPhone) {
          phone = nearPhone.phone;
        } else if (rawPhones[idx]) {
          phone = rawPhones[idx].phone;
        }
      }

      const vehicle = rawVehicles[idx]?.vehicle && !rawVehicles[idx].vehicle.includes('คันที่')
        ? rawVehicles[idx].vehicle
        : 'รถแก้กระแสไฟฟ้าขัดข้อง';

      rawTeams.push({
        name: p.name,
        vehicle,
        phone: phone || undefined
      });
    });
  }

  // Convert raw teams to DutyOfficer objects
  const officers: DutyOfficer[] = [];

  rawTeams.forEach((team, index) => {
    const carNum = index + 1;
    let name = team.name || baseShift?.troubleshooters[index]?.name || '';

    // If name is accidentally a status word, reject it
    if (isStatusString(name)) {
      name = baseShift?.troubleshooters[index]?.name || '';
    }

    let pos = 'ชชง.';
    let posFull = 'ช่างชำนาญการ';
    let phone = team.phone || '';

    // Strip parentheses e.g. "นายชัยสิทธิ์ กุดแก้ว (ชชง.)"
    const matchPos = name.match(/^(.*?)\s*\((.*?)\)$/);
    if (matchPos) {
      name = matchPos[1].trim();
      pos = matchPos[2].trim();
      posFull = pos === 'พชง.' ? 'พนักงานช่าง' : 'ช่างชำนาญการ';
    }

    // Match in personnel directory
    const dirMatch = findOfficerInDirectory(name);
    if (dirMatch) {
      name = dirMatch.name;
      pos = dirMatch.position;
      posFull = dirMatch.positionFull;
      if (!isPhoneString(phone)) {
        phone = dirMatch.phone;
      }
    }

    if (isRemovedPersonnel(name)) {
      return; // Skip removed officer completely
    }

    // If still no valid phone, fallback to baseShift or default
    if (!isPhoneString(phone)) {
      phone = baseShift?.troubleshooters[index]?.phone || '080-0000000';
    }

    const assignedVehicle =
      team.vehicle && isVehicleString(team.vehicle) && !team.vehicle.includes('คันที่')
        ? team.vehicle
        : 'รถแก้กระแสไฟฟ้าขัดข้อง';

    officers.push({
      id: `ts-sheet-${carNum}-${Date.now()}`,
      name,
      position: pos,
      positionFull: posFull,
      roleCategory: 'troubleshooter',
      roleTitle: 'พนักงานแก้ไฟฟ้าขัดข้อง',
      vehiclePlate: assignedVehicle,
      phone,
      rawPhone: phone.replace(/[^0-9]/g, ''),
      status: 'on_duty'
    });
  });

  return officers.length > 0 ? officers : (baseShift?.troubleshooters || []);
};

/**
 * Extract Notes
 */
const extractNotes = (row: any[], baseShift?: ShiftInfo): string => {
  if (row[20] && typeof row[20] === 'string' && row[20].trim() && row[20].trim() !== '-') {
    return row[20].trim();
  }
  for (let i = row.length - 1; i >= 11; i--) {
    const val = String(row[i] || '').trim();
    if (val && isNoteString(val)) {
      return val;
    }
  }
  return (
    baseShift?.note ||
    'พร้อมปฏิบัติหน้าที่แก้ไขกระแสไฟฟ้าขัดข้องตลอด 24 ชั่วโมง ติดต่อสายด่วน PEA 1129 หรือเบอร์สำนักงาน 053-453539'
  );
};

/**
 * Parses raw row array from Google Sheet into ShiftInfo object
 */
export const parseRowToShift = (
  row: any[],
  baseShift?: ShiftInfo,
  headers?: any[]
): ShiftInfo => {
  const { dayOfWeek, dayNumber, month, yearBE } = extractDateInfo(row, baseShift, headers);
  const { timeRange, shiftName } = extractShiftTime(row, baseShift, headers);
  const eoOfficer = extractEoOfficer(row, baseShift, headers);
  const troubleshooters = extractTroubleshooters(row, baseShift, headers, eoOfficer.name);
  const note = extractNotes(row, baseShift);

  return {
    id: `shift-sheet-${Date.now()}`,
    stationName: baseShift?.stationName || 'กฟส.ฝาง',
    stationFullName: baseShift?.stationFullName || 'การไฟฟ้าส่วนภูมิภาค สาขาฝาง',
    dayOfWeek,
    dayNumber,
    month,
    yearBE,
    timeRange,
    shiftName,
    mainPhone: baseShift?.mainPhone || '053-453539',
    peaCallCenter: baseShift?.peaCallCenter || '1129',
    location: baseShift?.location || '343 ม.4 ต.เวียง อ.ฝาง จ.เชียงใหม่ 50110',
    eoOfficer,
    troubleshooters,
    note,
    updatedAt: getBangkokTimestamp()
  };
};

/**
 * Fetches the latest shift row from Google Sheets Public GViz API (No OAuth/No Webhook needed if sheet is accessible)
 */
export const fetchLatestShiftFromGviz = async (
  spreadsheetId: string,
  baseShift?: ShiftInfo
): Promise<{ success: boolean; shift?: ShiftInfo; rowNumber?: number; message?: string }> => {
  try {
    const cleanId = spreadsheetId.replace(/\/.*$/, '').trim();
    const url = `https://docs.google.com/spreadsheets/d/${cleanId}/gviz/tq?tqx=out:json`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Google Sheet GViz ตอบกลับสถานะ ${response.status}`);
    }
    const text = await response.text();
    const match = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?/);
    if (!match || !match[1]) {
      throw new Error('ไม่สามารถแปลงข้อมูลรูปแบบ Google Visualization ได้');
    }
    const json = JSON.parse(match[1]);
    if (json.status !== 'ok' || !json.table || !json.table.rows || json.table.rows.length === 0) {
      return {
        success: false,
        message: 'Google Sheet ยังไม่มีแถวข้อมูลเวร'
      };
    }

    const rows = json.table.rows;
    const lastRowObj = rows[rows.length - 1];
    const rowValues = (lastRowObj.c || []).map((cell: any) => {
      if (!cell) return '';
      if (cell.f !== undefined && cell.f !== null && cell.f !== '') return cell.f;
      if (cell.v !== undefined && cell.v !== null) return cell.v;
      return '';
    });
    const headers = (json.table.cols || []).map((col: any) => col.label || '');

    const parsedShift = parseRowToShift(rowValues, baseShift, headers);
    return {
      success: true,
      shift: parsedShift,
      rowNumber: rows.length + 1,
      message: `ดึงข้อมูลแถวล่าสุด (แถวที่ ${rows.length + 1}) จาก Google Sheet สำเร็จ`
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'ไม่สามารถดึงข้อมูลผ่าน Google Visualization ได้'
    };
  }
};

/**
 * Fetches the latest shift row from Google Apps Script Webhook (doGet) or CSV/OAuth/GViz
 */
export const fetchLatestShiftFromWebhook = async (
  webhookUrl: string,
  baseShift?: ShiftInfo
): Promise<{ success: boolean; shift?: ShiftInfo; rowNumber?: number; message?: string }> => {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl) {
    return {
      success: false,
      message: 'กรุณาระบุ Webhook URL'
    };
  }

  const fetchUrl = cleanUrl.includes('?') ? `${cleanUrl}&action=getLatest` : `${cleanUrl}?action=getLatest`;

  try {
    const response = await fetch(fetchUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(`เซิร์ฟเวอร์ตอบกลับสถานะ ${response.status}`);
    }

    const text = await response.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Apps Script ยังไม่ได้ Deploy ฟังก์ชัน doGet หรือคืนค่าไม่ใช่ JSON');
    }

    if (data.result === 'success' && data.data) {
      const parsedShift = parseRowToShift(data.data, baseShift, data.headers);
      return {
        success: true,
        shift: parsedShift,
        rowNumber: data.rowNumber,
        message: `ดึงข้อมูลแถวล่าสุด (แถวที่ ${data.rowNumber || 'ล่าสุด'}) สำเร็จ`
      };
    } else if (data.result === 'empty') {
      return {
        success: false,
        message: 'Google Sheet ยังไม่มีแถวข้อมูลเวรที่บันทึกไว้'
      };
    } else {
      return {
        success: false,
        message: data.error || 'ไม่พบข้อมูลใน Google Sheet'
      };
    }
  } catch (error: any) {
    // Check if user has stored sheetId to try fallback
    const storedSheetId = getActiveSheetId();
    if (storedSheetId) {
      const gvizRes = await fetchLatestShiftFromGviz(storedSheetId, baseShift);
      if (gvizRes.success) {
        return gvizRes;
      }
    }

    return {
      success: false,
      message: error?.message?.includes('Failed to fetch')
        ? 'ไม่สามารถเชื่อมต่อ Webhook ได้ หรือยังไม่ได้ Deploy ฟังก์ชัน doGet ใน Apps Script (เวอร์ชันใหม่)'
        : error?.message || 'ไม่สามารถดึงข้อมูลจาก Google Sheet ได้'
    };
  }
};

/**
 * Fetches the latest shift row from Google Sheets API using OAuth access token
 */
export const fetchLatestShiftFromOAuth = async (
  accessToken: string,
  spreadsheetId: string,
  baseShift?: ShiftInfo
): Promise<{ success: boolean; shift?: ShiftInfo; rowNumber?: number; message?: string }> => {
  try {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A:V?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error?.message || 'ไม่สามารถอ่านข้อมูลจาก Google Sheet ได้');
    }

    const data = await response.json();
    const rows = data.values as any[][];

    if (!rows || rows.length <= 1) {
      return {
        success: false,
        message: 'Google Sheet ยังไม่มีข้อมูลตารางเวร (มีเฉพาะหัวตาราง)'
      };
    }

    const headers = rows[0];
    const lastRowIndex = rows.length - 1;
    const lastRow = rows[lastRowIndex];

    const parsedShift = parseRowToShift(lastRow, baseShift, headers);
    return {
      success: true,
      shift: parsedShift,
      rowNumber: lastRowIndex + 1,
      message: `ดึงข้อมูลแถวล่าสุด (แถวที่ ${lastRowIndex + 1}) จาก Google Sheet สำเร็จ`
    };
  } catch (error: any) {
    console.error('Error fetching latest shift from OAuth:', error);
    throw error;
  }
};

/**
 * Item structure for all shifts retrieved from Google Sheets
 */
export interface FetchedShiftItem {
  rowNumber: number;
  shift: ShiftInfo;
  rawValues?: any[];
}

export interface FetchAllShiftsResult {
  success: boolean;
  shifts: FetchedShiftItem[];
  totalRows: number;
  availableMonths: string[];
  availableYears: number[];
  message?: string;
}

/**
 * Helper to process an array of rows and collect unique months/years
 */
const processShiftRows = (
  rawRows: any[],
  headers: any[],
  baseShift?: ShiftInfo
): { shifts: FetchedShiftItem[]; months: string[]; years: number[] } => {
  const shifts: FetchedShiftItem[] = rawRows.map((r, idx) => {
    const rowVals = r.values || r;
    const rowNum = r.rowNumber || idx + 2;
    const parsed = parseRowToShift(rowVals, baseShift, headers);
    return {
      rowNumber: rowNum,
      shift: parsed,
      rawValues: rowVals
    };
  });

  const monthsSet = new Set<string>();
  const yearsSet = new Set<number>();
  shifts.forEach((item) => {
    if (item.shift.month) monthsSet.add(item.shift.month);
    if (item.shift.yearBE && item.shift.yearBE > 2500) yearsSet.add(item.shift.yearBE);
  });

  // Sort shifts by newest first (descending rowNumber)
  shifts.reverse();

  return {
    shifts,
    months: Array.from(monthsSet),
    years: Array.from(yearsSet).sort((a, b) => b - a)
  };
};

/**
 * Fetch all shift rows from Webhook (doGet with action=getAll)
 */
export const fetchAllShiftsFromWebhook = async (
  webhookUrl: string,
  baseShift?: ShiftInfo
): Promise<FetchAllShiftsResult> => {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl) {
    return { success: false, shifts: [], totalRows: 0, availableMonths: [], availableYears: [], message: 'กรุณาระบุ Webhook URL' };
  }

  const fetchUrl = cleanUrl.includes('?') ? `${cleanUrl}&action=getAll` : `${cleanUrl}?action=getAll`;

  try {
    const response = await fetch(fetchUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });

    if (!response.ok) {
      throw new Error(`เซิร์ฟเวอร์ตอบกลับสถานะ ${response.status}`);
    }

    const text = await response.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Apps Script ยังไม่ได้ Deploy ฟังก์ชัน doGet หรือคืนค่าไม่ใช่ JSON');
    }

    if (data.result === 'success') {
      const headers = data.headers || [];
      const rawRows = data.rows || (data.data ? [{ rowNumber: data.rowNumber || 2, values: data.data }] : []);
      const { shifts, months, years } = processShiftRows(rawRows, headers, baseShift);

      return {
        success: true,
        shifts,
        totalRows: shifts.length,
        availableMonths: months,
        availableYears: years,
        message: `ดึงข้อมูลเวรทั้งหมด ${shifts.length} รายการจาก Google Sheet สำเร็จ`
      };
    } else if (data.result === 'empty') {
      return {
        success: true,
        shifts: [],
        totalRows: 0,
        availableMonths: [],
        availableYears: [],
        message: 'Google Sheet ยังไม่มีข้อมูลเวรที่บันทึกไว้'
      };
    } else {
      return {
        success: false,
        shifts: [],
        totalRows: 0,
        availableMonths: [],
        availableYears: [],
        message: data.error || data.message || 'ไม่พบข้อมูลใน Google Sheet'
      };
    }
  } catch (error: any) {
    const storedSheetId = getActiveSheetId();
    if (storedSheetId) {
      const gvizRes = await fetchAllShiftsFromGviz(storedSheetId, baseShift);
      if (gvizRes.success) return gvizRes;
    }
    return {
      success: false,
      shifts: [],
      totalRows: 0,
      availableMonths: [],
      availableYears: [],
      message: error?.message || 'ไม่สามารถดึงข้อมูลจาก Webhook ได้'
    };
  }
};

/**
 * Fetch all shift rows via GViz (public/shared Google Sheet)
 */
export const fetchAllShiftsFromGviz = async (
  spreadsheetId: string,
  baseShift?: ShiftInfo
): Promise<FetchAllShiftsResult> => {
  try {
    const cleanId = spreadsheetId.replace(/\/.*$/, '').trim();
    const url = `https://docs.google.com/spreadsheets/d/${cleanId}/gviz/tq?tqx=out:json`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Google Sheet GViz ตอบกลับสถานะ ${response.status}`);
    }
    const text = await response.text();
    const match = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?/);
    if (!match || !match[1]) {
      throw new Error('ไม่สามารถแปลงข้อมูลรูปแบบ Google Visualization ได้');
    }
    const json = JSON.parse(match[1]);
    if (json.status !== 'ok' || !json.table || !json.table.rows || json.table.rows.length === 0) {
      return {
        success: true,
        shifts: [],
        totalRows: 0,
        availableMonths: [],
        availableYears: [],
        message: 'Google Sheet ยังไม่มีแถวข้อมูลเวร'
      };
    }

    const headers = (json.table.cols || []).map((col: any) => col.label || '');
    const rawRows = json.table.rows.map((rowObj: any, idx: number) => {
      const rowValues = (rowObj.c || []).map((cell: any) => {
        if (!cell) return '';
        if (cell.f !== undefined && cell.f !== null && cell.f !== '') return cell.f;
        if (cell.v !== undefined && cell.v !== null) return cell.v;
        return '';
      });
      return {
        rowNumber: idx + 2,
        values: rowValues
      };
    });

    const { shifts, months, years } = processShiftRows(rawRows, headers, baseShift);

    return {
      success: true,
      shifts,
      totalRows: shifts.length,
      availableMonths: months,
      availableYears: years,
      message: `ดึงข้อมูลเวรทั้งหมด ${shifts.length} รายการจาก Google Sheet สำเร็จ`
    };
  } catch (err: any) {
    return {
      success: false,
      shifts: [],
      totalRows: 0,
      availableMonths: [],
      availableYears: [],
      message: err.message || 'ไม่สามารถดึงข้อมูลผ่าน Google Visualization ได้'
    };
  }
};

/**
 * Fetch all shift rows via OAuth
 */
export const fetchAllShiftsFromOAuth = async (
  accessToken: string,
  spreadsheetId: string,
  baseShift?: ShiftInfo
): Promise<FetchAllShiftsResult> => {
  try {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A:V?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error?.message || 'ไม่สามารถอ่านข้อมูลจาก Google Sheet ได้');
    }

    const data = await response.json();
    const rows = data.values as any[][];

    if (!rows || rows.length <= 1) {
      return {
        success: true,
        shifts: [],
        totalRows: 0,
        availableMonths: [],
        availableYears: [],
        message: 'Google Sheet ยังไม่มีข้อมูลตารางเวร (มีเฉพาะหัวตาราง)'
      };
    }

    const headers = rows[0];
    const dataRows = rows.slice(1).map((vals, idx) => ({
      rowNumber: idx + 2,
      values: vals
    }));

    const { shifts, months, years } = processShiftRows(dataRows, headers, baseShift);

    return {
      success: true,
      shifts,
      totalRows: shifts.length,
      availableMonths: months,
      availableYears: years,
      message: `ดึงข้อมูลเวรทั้งหมด ${shifts.length} รายการจาก Google Sheet สำเร็จ`
    };
  } catch (error: any) {
    return {
      success: false,
      shifts: [],
      totalRows: 0,
      availableMonths: [],
      availableYears: [],
      message: error.message || 'ไม่สามารถอ่านข้อมูลผ่าน OAuth ได้'
    };
  }
};

/**
 * Unified fetch all shifts supporting either Webhook or OAuth
 */
export const fetchAllShifts = async ({
  saveMode,
  webhookUrl,
  sheetId,
  accessToken,
  baseShift
}: {
  saveMode: 'webhook' | 'oauth';
  webhookUrl?: string;
  sheetId?: string;
  accessToken?: string | null;
  baseShift?: ShiftInfo;
}): Promise<FetchAllShiftsResult> => {
  if (saveMode === 'webhook') {
    if (!webhookUrl) {
      return {
        success: false,
        shifts: [],
        totalRows: 0,
        availableMonths: [],
        availableYears: [],
        message: 'กรุณาระบุ Webhook URL'
      };
    }
    return await fetchAllShiftsFromWebhook(webhookUrl, baseShift);
  } else {
    if (!sheetId) {
      return {
        success: false,
        shifts: [],
        totalRows: 0,
        availableMonths: [],
        availableYears: [],
        message: 'กรุณาระบุ Google Sheet ID'
      };
    }
    if (accessToken) {
      return await fetchAllShiftsFromOAuth(accessToken, sheetId, baseShift);
    }
    return await fetchAllShiftsFromGviz(sheetId, baseShift);
  }
};

