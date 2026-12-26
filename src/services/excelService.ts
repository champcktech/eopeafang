import * as XLSX from 'xlsx';
import { ShiftInfo } from '../types';

/**
 * Excel export service for PEA Fang Linemen & EO shift data
 */

export interface ExcelExportOptions {
  fileName?: string;
  sheetTitle?: string;
  selectedMonth?: string;
  selectedYear?: string | number;
}

/**
 * Converts status code to readable Thai text
 */
const getStatusThai = (status?: string): string => {
  switch (status) {
    case 'available':
      return 'พร้อมปฏิบัติงาน';
    case 'on_duty':
      return 'ประจำการ';
    case 'dispatched':
      return 'ออกปฏิบัติงาน';
    case 'break':
      return 'พักเวร';
    default:
      return 'พร้อมปฏิบัติงาน';
  }
};

/**
 * Exports multiple shifts (e.g. pulled by month from Google Sheet) to an Excel (.xlsx) file
 */
export const exportShiftsToExcel = (
  shifts: ShiftInfo[],
  options: ExcelExportOptions = {}
): void => {
  if (!shifts || shifts.length === 0) {
    throw new Error('ไม่มีข้อมูลเวรสำหรับส่งออกเป็นไฟล์ Excel');
  }

  const {
    fileName,
    sheetTitle = 'ตารางเวร กฟส.ฝาง',
    selectedMonth,
    selectedYear
  } = options;

  // 1. Prepare Header and Metadata Rows
  const filterDesc =
    selectedMonth && selectedMonth !== 'all'
      ? `ประจำเดือน ${selectedMonth} ${selectedYear && selectedYear !== 'all' ? `พ.ศ. ${selectedYear}` : ''}`
      : selectedYear && selectedYear !== 'all'
      ? `ประจำปี พ.ศ. ${selectedYear}`
      : 'ทั้งหมด';

  const rows: any[][] = [];

  // Title Row
  rows.push(['การไฟฟ้าส่วนภูมิภาค สาขาฝาง (กฟส.ฝาง)']);
  rows.push([`ตารางเวรผู้สั่งการ E/O และทีมช่างแก้กระแสไฟฟ้าขัดข้อง (${filterDesc})`]);
  rows.push([`ข้อมูล ณ วันที่ส่งออก: ${new Date().toLocaleDateString('th-TH')} | รวมทั้งหมด ${shifts.length} เวร`]);
  rows.push([]); // blank separator

  // Column Headers (aligned 1:1 with PEA Fang Google Sheet 22-column schema)
  const headers = [
    'ลำดับ',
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
  rows.push(headers);

  // Data rows
  shifts.forEach((s, index) => {
    const cleanDayOfWeek = s.dayOfWeek.startsWith('วัน') ? s.dayOfWeek : `วัน${s.dayOfWeek}`;
    const formattedDateBE = `${s.dayNumber} ${s.month} ${s.yearBE}`;

    const ts1 = s.troubleshooters?.[0];
    const ts2 = s.troubleshooters?.[1];
    const ts3 = s.troubleshooters?.[2];

    const ts1Display = ts1 ? (ts1.position ? `${ts1.name} (${ts1.position})` : ts1.name) : '-';
    const ts2Display = ts2 ? (ts2.position ? `${ts2.name} (${ts2.position})` : ts2.name) : '-';
    const ts3Display = ts3 ? (ts3.position ? `${ts3.name} (${ts3.position})` : ts3.name) : '-';

    rows.push([
      index + 1,
      formattedDateBE,
      cleanDayOfWeek,
      s.dayNumber,
      s.month,
      s.yearBE,
      s.timeRange,
      s.shiftName || `กะ ${s.timeRange}`,
      s.eoOfficer?.name || '-',
      s.eoOfficer?.position || 'พชง.',
      s.eoOfficer?.phone || '-',
      ts1Display,
      ts1?.vehiclePlate && !ts1.vehiclePlate.includes('คันที่') ? ts1.vehiclePlate : 'รถแก้กระแสไฟฟ้าขัดข้อง',
      ts1?.phone || '-',
      ts2Display,
      ts2?.vehiclePlate && !ts2.vehiclePlate.includes('คันที่') ? ts2.vehiclePlate : 'รถแก้กระแสไฟฟ้าขัดข้อง',
      ts2?.phone || '-',
      ts3Display,
      ts3?.vehiclePlate && !ts3.vehiclePlate.includes('คันที่') ? ts3.vehiclePlate : 'รถแก้กระแสไฟฟ้าขัดข้อง',
      ts3?.phone || '-',
      s.note || 'กฟส.ฝาง (ครอบคลุม อ.ฝาง, อ.แม่อาย, อ.เวียงแหง)',
      getStatusThai(s.eoOfficer?.status),
      s.updatedAt || '-'
    ]);
  });

  // Create worksheet
  const worksheet = XLSX.utils.aoa_to_sheet(rows);

  // Set column widths
  worksheet['!cols'] = [
    { wch: 6 },  // ลำดับ
    { wch: 18 }, // วัน/เดือน/ปี (พ.ศ.)
    { wch: 14 }, // วันในสัปดาห์
    { wch: 8 },  // วันที่
    { wch: 14 }, // เดือน
    { wch: 10 }, // ปี พ.ศ.
    { wch: 18 }, // ช่วงเวลาเวร
    { wch: 22 }, // ชื่อกะ
    { wch: 26 }, // ผู้สั่งการ E/O (ชื่อ-สกุล)
    { wch: 14 }, // ตำแหน่ง E/O
    { wch: 15 }, // เบอร์โทร E/O
    { wch: 16 }, // สถานะ E/O
    { wch: 28 }, // ชุดแก้ไฟ 1: ผู้ปฏิบัติงาน
    { wch: 28 }, // ชุดแก้ไฟ 1: ทะเบียนรถ
    { wch: 15 }, // ชุดแก้ไฟ 1: เบอร์โทร
    { wch: 28 }, // ชุดแก้ไฟ 2: ผู้ปฏิบัติงาน
    { wch: 28 }, // ชุดแก้ไฟ 2: ทะเบียนรถ
    { wch: 15 }, // ชุดแก้ไฟ 2: เบอร์โทร
    { wch: 28 }, // ชุดแก้ไฟ 3: ผู้ปฏิบัติงาน
    { wch: 28 }, // ชุดแก้ไฟ 3: ทะเบียนรถ
    { wch: 15 }, // ชุดแก้ไฟ 3: เบอร์โทร
    { wch: 30 }, // พื้นที่รับผิดชอบ/หมายเหตุ
    { wch: 24 }  // เวลาที่บันทึกเข้าระบบ
  ];

  // Create workbook
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetTitle.slice(0, 31));

  // Determine output filename
  let defaultName = 'ตารางเวร_กฟส_ฝาง';
  if (selectedMonth && selectedMonth !== 'all') {
    defaultName += `_เดือน${selectedMonth}`;
  }
  if (selectedYear && selectedYear !== 'all') {
    defaultName += `_${selectedYear}`;
  }
  const finalFileName = fileName || `${defaultName}.xlsx`;

  // Trigger browser download
  XLSX.writeFile(workbook, finalFileName);
};

/**
 * Exports current single shift as a comprehensive Excel document
 */
export const exportSingleShiftToExcel = (shift: ShiftInfo, customFileName?: string): void => {
  const cleanDayOfWeek = shift.dayOfWeek.startsWith('วัน') ? shift.dayOfWeek : `วัน${shift.dayOfWeek}`;
  const dateStr = `${shift.dayNumber}_${shift.month}_${shift.yearBE}`;
  const fileName = customFileName || `ตารางเวร_กฟส_ฝาง_${cleanDayOfWeek}_${dateStr}.xlsx`;

  exportShiftsToExcel([shift], {
    fileName,
    sheetTitle: `เวร ${shift.dayNumber} ${shift.month}`
  });
};
