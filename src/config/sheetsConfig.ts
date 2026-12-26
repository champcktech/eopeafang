/**
 * การตั้งค่า Google Sheets เชื่อมต่อส่วนกลางสำหรับ กฟส.ฝาง
 * เมื่อระบุ Webhook URL หรือ Spreadsheet ID ที่นี่ ทุกเครื่องและทุกคนที่เปิดใช้งานเว็บ
 * จะเชื่อมต่อกับ Google Sheet นี้โดยตรงทันที ไม่ต้องกดล็อกอินหรือตั้งค่าซ้ำ
 */

export interface SheetsConfig {
  webhookUrl: string;
  sheetId: string;
  sheetTitle: string;
  defaultMode: 'webhook' | 'oauth';
}

export const DEFAULT_SHEETS_CONFIG: SheetsConfig = {
  // วาง Google Apps Script Webhook URL ที่นี่เพื่อให้เชื่อมต่ออัตโนมัติ 100% ทุกเครื่อง
  webhookUrl: 'https://script.google.com/macros/s/AKfycbyRg1uiXWxmV1f2OtaExPId3CPEKG0CBNa9azHFJ-mkV8qV_5XP2nSkeSWsF1b8e7aT/exec',
  // หรือวาง Google Spreadsheet ID ที่นี่
  sheetId: '',
  sheetTitle: 'ตารางเวรแก้ไฟฟ้าขัดข้อง_กฟส_ฝาง',
  defaultMode: 'webhook'
};

/**
 * ดึง Webhook URL ปัจจุบัน (優先ค่าจาก localStorage หากผู้ดูแลระบบแก้ไขหน้าเว็บ หรือใช้ค่าเริ่มต้นส่วนกลาง)
 */
export function getActiveWebhookUrl(): string {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('pea_fang_sheets_webhook_url');
    if (saved && saved.trim()) return saved.trim();
  }
  return DEFAULT_SHEETS_CONFIG.webhookUrl.trim();
}

/**
 * ดึง Spreadsheet ID ปัจจุบัน
 */
export function getActiveSheetId(): string {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('pea_fang_sheets_id');
    if (saved && saved.trim()) return saved.trim();
  }
  return DEFAULT_SHEETS_CONFIG.sheetId.trim();
}

/**
 * ดึงโหมดการบันทึกข้อมูล
 */
export function getActiveSaveMode(): 'webhook' | 'oauth' {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('pea_fang_sheets_save_mode');
    if (saved === 'oauth' && localStorage.getItem('pea_fang_sheets_id')) {
      return 'oauth';
    }
    if (saved === 'webhook') return 'webhook';
  }
  return DEFAULT_SHEETS_CONFIG.defaultMode;
}
