import React, { useState, useEffect, useMemo } from 'react';
import {
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Plus,
  RefreshCw,
  LogOut,
  Sparkles,
  Database,
  Calendar,
  User as UserIcon,
  Phone,
  ShieldCheck,
  Lock,
  Unlock,
  Key,
  Eye,
  EyeOff,
  Copy,
  Check,
  Send,
  HelpCircle,
  X,
  Search,
  Filter,
  Clock,
  ArrowRight,
  Share2,
  SlidersHorizontal,
  ChevronRight,
  Truck,
  Download
} from 'lucide-react';
import { User } from 'firebase/auth';
import { ShiftInfo } from '../types';
import {
  googleSignIn,
  logoutGoogle,
  getAccessToken,
  initAuth
} from '../services/googleAuth';
import {
  createNewShiftSpreadsheet,
  appendShiftToSheet,
  appendShiftViaWebhook,
  verifySpreadsheetAccess,
  fetchLatestShiftFromWebhook,
  fetchLatestShiftFromOAuth,
  fetchAllShifts,
  FetchedShiftItem,
  SHEET_HEADERS,
  getBangkokTimestamp
} from '../services/googleSheetsService';
import { exportShiftsToExcel, exportSingleShiftToExcel } from '../services/excelService';
import { getBangkokCurrentDate, THAI_MONTHS } from '../utils/helpers';
import { getActiveWebhookUrl, getActiveSheetId, getActiveSaveMode, DEFAULT_SHEETS_CONFIG } from '../config/sheetsConfig';

const ADMIN_PASSCODE = 'Moomoo1129';

const APPS_SCRIPT_CODE = `// ==========================================
// Google Apps Script สำหรับระบบเวร กฟส.ฝาง (PEA Fang)
// รองรับการบันทึก 22 คอลัมน์มาตรฐาน และดึงประวัติเวร
// ==========================================

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.tryLock(10000);
  
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    var data = JSON.parse(e.postData.contents);
    
    // 1. หากส่งข้อมูลแบบ rowValues หรือ values มา บันทึกลงแถวทันที (22 คอลัมน์ตรงเป๊ะ)
    var row = data.rowValues || data.values;
    if (row && Array.isArray(row)) {
      sheet.appendRow(row);
      return ContentService
        .createTextOutput(JSON.stringify({ "result": "success", "row": sheet.getLastRow() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    
    // 2. จัดเรียงข้อมูล 22 คอลัมน์มาตรฐาน กฟส.ฝาง
    var statusVal = data.status || data.eoStatus || 'ประจำการ';
    var defaultRow = [
      data.formattedDateBE || '',
      data.dayOfWeek || '',
      data.dayNumber || '',
      data.month || '',
      data.yearBE || '',
      data.period || '',
      data.shiftName || '',
      data.eoName || '',
      data.eoPosition || '',
      data.eoPhone || '',
      data.team1Name || '',
      data.team1Vehicle || '',
      data.team1Phone || '',
      data.team2Name || '',
      data.team2Vehicle || '',
      data.team2Phone || '',
      data.team3Name || '',
      data.team3Vehicle || '',
      data.team3Phone || '',
      data.notes || '',
      statusVal,
      data.savedAt || ''
    ];
    
    sheet.appendRow(defaultRow);
    
    return ContentService
      .createTextOutput(JSON.stringify({ "result": "success", "row": sheet.getLastRow() }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService
      .createTextOutput(JSON.stringify({ "result": "error", "error": error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    var lastRow = sheet.getLastRow();
    
    if (lastRow <= 1) {
      return ContentService
        .createTextOutput(JSON.stringify({ "result": "empty", "message": "ยังไม่มีข้อมูลเวร", "rows": [] }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    
    var lastCol = Math.max(sheet.getLastColumn(), 22);
    var dataRange = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    var headers = dataRange[0];
    
    var param = (e && e.parameter) || {};
    var action = param.action || 'getAll';
    
    if (action === 'getLatest') {
      return ContentService
        .createTextOutput(JSON.stringify({
          "result": "success",
          "rowNumber": lastRow,
          "headers": headers,
          "data": dataRange[dataRange.length - 1]
        }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    
    var allRows = [];
    for (var i = 1; i < dataRange.length; i++) {
      allRows.push({
        "rowNumber": i + 1,
        "values": dataRange[i]
      });
    }
    
    return ContentService
      .createTextOutput(JSON.stringify({
        "result": "success",
        "totalRows": allRows.length,
        "headers": headers,
        "rows": allRows
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService
      .createTextOutput(JSON.stringify({ "result": "error", "error": error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

interface GoogleSheetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  shift: ShiftInfo;
  onApplyShiftFromSheet?: (fetchedShift: ShiftInfo) => void;
  initialTab?: 'save' | 'history';
}

export const GoogleSheetsModal: React.FC<GoogleSheetsModalProps> = ({
  isOpen,
  onClose,
  shift,
  onApplyShiftFromSheet,
  initialTab = 'save'
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [isCreatingSheet, setIsCreatingSheet] = useState(false);

  // Storage states
  const [webhookUrl, setWebhookUrl] = useState<string>(() => {
    return getActiveWebhookUrl();
  });
  const [sheetId, setSheetId] = useState<string>(() => {
    return getActiveSheetId();
  });
  const [sheetTitle, setSheetTitle] = useState<string>(() => {
    return localStorage.getItem('pea_fang_sheets_title') || DEFAULT_SHEETS_CONFIG.sheetTitle;
  });

  // Mode: 'webhook' (No login required) vs 'oauth' (Direct Google Login)
  const [saveMode, setSaveMode] = useState<'webhook' | 'oauth'>(() => {
    return getActiveSaveMode();
  });

  const [inputWebhookUrl, setInputWebhookUrl] = useState('');
  const [inputSheetIdOrUrl, setInputSheetIdOrUrl] = useState('');
  const [isCustomConfigOpen, setIsCustomConfigOpen] = useState(false);
  const [showScriptGuide, setShowScriptGuide] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  // Admin Security Lock for preventing unauthorized Google Sheets changes
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [showPasswordModal, setShowPasswordModal] = useState<boolean>(false);
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [showPasswordText, setShowPasswordText] = useState<boolean>(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'create' | 'change' | null>(null);

  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
    url?: string;
  } | null>(null);

  // Tab states: 'save' vs 'history'
  const [activeTab, setActiveTab] = useState<'save' | 'history'>(initialTab || 'save');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, isOpen]);

  // Monthly Filter / History states
  const [fetchedShifts, setFetchedShifts] = useState<FetchedShiftItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [hasFetchedHistory, setHasFetchedHistory] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [copiedLineShiftId, setCopiedLineShiftId] = useState<number | null>(null);
  const [appliedShiftId, setAppliedShiftId] = useState<number | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  // Confirmation modal before destructive/modifying write
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);

  // Initialize auth
  useEffect(() => {
    const unsubscribe = initAuth(
      (currentUser, currentToken) => {
        setUser(currentUser);
        setToken(currentToken);
      },
      () => {
        setUser(null);
        setToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const extractSpreadsheetId = (input: string): string => {
    const trimmed = input.trim();
    const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (match && match[1]) {
      return match[1];
    }
    return trimmed;
  };

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setStatusMessage(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setStatusMessage({
          type: 'success',
          text: `เข้าสู่ระบบสำเร็จในชื่อ ${result.user.displayName || result.user.email}`
        });
      }
    } catch (err: any) {
      console.error(err);
      setStatusMessage({
        type: 'error',
        text: err.message || 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
      });
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logoutGoogle();
    setUser(null);
    setToken(null);
    setStatusMessage({
      type: 'info',
      text: 'ออกจากระบบ Google เรียบร้อยแล้ว'
    });
  };

  const handleRequestConfig = () => {
    if (!isUnlocked) {
      setPendingAction('change');
      setPasswordInput('');
      setPasswordError(null);
      setShowPasswordModal(true);
    } else {
      setIsCustomConfigOpen(!isCustomConfigOpen);
    }
  };

  const handleVerifyPassword = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (passwordInput.trim() === ADMIN_PASSCODE) {
      setIsUnlocked(true);
      setShowPasswordModal(false);
      setPasswordInput('');
      setPasswordError(null);

      if (pendingAction === 'change') {
        setIsCustomConfigOpen(true);
      } else if (pendingAction === 'create') {
        setTimeout(() => {
          handleCreateNewSheetUnlocked();
        }, 100);
      }
      setPendingAction(null);
      setStatusMessage({
        type: 'success',
        text: 'ปลดล็อคโหมดผู้ดูแลระบบสำเร็จ (สามารถแก้ไขการเชื่อมต่อได้แล้ว)'
      });
    } else {
      setPasswordError('รหัสผ่านไม่ถูกต้อง (กรุณากรอกรหัสผ่าน Admin ให้ถูกต้อง)');
    }
  };

  const handleCreateNewSheet = () => {
    if (!token) {
      setStatusMessage({ type: 'error', text: 'กรุณาเข้าสู่ระบบด้วย Google ก่อนสร้างไฟล์' });
      return;
    }
    if (!isUnlocked) {
      setPendingAction('create');
      setPasswordInput('');
      setPasswordError(null);
      setShowPasswordModal(true);
      return;
    }
    handleCreateNewSheetUnlocked();
  };

  const handleCreateNewSheetUnlocked = async () => {
    if (!token) {
      setStatusMessage({ type: 'error', text: 'กรุณาเข้าสู่ระบบด้วย Google ก่อนสร้างไฟล์' });
      return;
    }
    setIsCreatingSheet(true);
    setStatusMessage(null);
    try {
      const customTitle = `ตารางเวรแก้ไฟฟ้าขัดข้อง_กฟส_ฝาง_${shift.month}_${shift.yearBE}`;
      const newSheet = await createNewShiftSpreadsheet(token, customTitle);
      setSheetId(newSheet.id);
      setSheetTitle(customTitle);
      localStorage.setItem('pea_fang_sheets_id', newSheet.id);
      localStorage.setItem('pea_fang_sheets_title', customTitle);

      setStatusMessage({
        type: 'success',
        text: `สร้างไฟล์ Google Sheet ใหม่สำเร็จ: "${customTitle}"`,
        url: newSheet.url
      });
    } catch (err: any) {
      console.error(err);
      setStatusMessage({
        type: 'error',
        text: err.message || 'เกิดข้อผิดพลาดในการสร้าง Google Sheet'
      });
    } finally {
      setIsCreatingSheet(false);
    }
  };

  const handleSaveWebhookConfig = () => {
    if (!inputWebhookUrl.trim()) {
      setStatusMessage({ type: 'error', text: 'กรุณากรอก Google Apps Script Webhook URL' });
      return;
    }
    const cleanUrl = inputWebhookUrl.trim();
    setWebhookUrl(cleanUrl);
    localStorage.setItem('pea_fang_sheets_webhook_url', cleanUrl);
    setIsCustomConfigOpen(false);
    setInputWebhookUrl('');
    setStatusMessage({
      type: 'success',
      text: 'บันทึก Webhook URL สำเร็จ! ทุกคนในทีมสามารถกดบันทึกได้ทันทีโดยไม่ต้องล็อกอิน'
    });
  };

  const handleConnectExistingSheet = async () => {
    if (!token) {
      setStatusMessage({ type: 'error', text: 'กรุณาเข้าสู่ระบบด้วย Google ก่อน' });
      return;
    }
    const cleanId = extractSpreadsheetId(inputSheetIdOrUrl);
    if (!cleanId) {
      setStatusMessage({ type: 'error', text: 'กรุณากรอกลิงก์หรือ Spreadsheet ID ของ Google Sheet' });
      return;
    }

    setIsSaving(true);
    setStatusMessage(null);
    try {
      const verified = await verifySpreadsheetAccess(token, cleanId);
      setSheetId(cleanId);
      setSheetTitle(verified.title);
      localStorage.setItem('pea_fang_sheets_id', cleanId);
      localStorage.setItem('pea_fang_sheets_title', verified.title);
      setIsCustomConfigOpen(false);
      setInputSheetIdOrUrl('');

      setStatusMessage({
        type: 'success',
        text: `เชื่อมต่อกับ Google Sheet "${verified.title}" สำเร็จ`,
        url: `https://docs.google.com/spreadsheets/d/${cleanId}/edit`
      });
    } catch (err: any) {
      console.error(err);
      setStatusMessage({
        type: 'error',
        text: err.message || 'ไม่สามารถเข้าถึง Google Sheet นี้ได้ โปรดตรวจสอบสิทธิ์หรือลิงก์'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyScript = () => {
    navigator.clipboard.writeText(APPS_SCRIPT_CODE);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2500);
  };

  // Trigger Confirmation modal
  const handleOpenConfirm = () => {
    if (saveMode === 'webhook') {
      if (!webhookUrl) {
        setStatusMessage({
          type: 'error',
          text: 'ยังไม่ได้ตั้งค่า Webhook URL กรุณากด "ตั้งค่า Webhook" เพื่อระบุ URL จาก Apps Script'
        });
        return;
      }
    } else {
      if (!token) {
        setStatusMessage({ type: 'error', text: 'กรุณาเข้าสู่ระบบ Google ก่อนทำการบันทึก' });
        return;
      }
      if (!sheetId) {
        setStatusMessage({
          type: 'error',
          text: 'กรุณาสร้างหรือระบุ Google Sheet ปลายทางก่อนทำการบันทึก'
        });
        return;
      }
    }
    setShowConfirmDialog(true);
  };

  // Execute Actual Append
  const handleExecuteSave = async () => {
    setShowConfirmDialog(false);
    setIsSaving(true);
    setStatusMessage(null);
    try {
      if (saveMode === 'webhook') {
        await appendShiftViaWebhook(webhookUrl, shift);
        setStatusMessage({
          type: 'success',
          text: `ส่งข้อมูลเวรวันที่ ${shift.dayNumber} ${shift.month} ${shift.yearBE} ลง Google Sheet สำเร็จเรียบร้อย (ไม่ต้องล็อกอิน)!`
        });
      } else {
        const activeToken = token || (await getAccessToken());
        if (!activeToken) {
          throw new Error('ไม่พบ Access Token กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
        }

        const result = await appendShiftToSheet(activeToken, sheetId, shift);
        setStatusMessage({
          type: 'success',
          text: `บันทึกข้อมูลเวรวันที่ ${shift.dayNumber} ${shift.month} ${shift.yearBE} ลง Google Sheet สำเร็จเรียบร้อย!`,
          url: result.spreadsheetUrl
        });
      }
    } catch (err: any) {
      console.error(err);
      const isScopeError =
        err.message?.includes('insufficient') ||
        err.message?.includes('scopes') ||
        err.message?.includes('403');
      setStatusMessage({
        type: 'error',
        text: isScopeError
          ? 'สิทธิ์การเข้าถึง Google Sheets ไม่เพียงพอ กรุณากด "เข้าสู่ระบบเพื่ออนุญาตสิทธิ์" ด้านล่าง'
          : err.message || 'บันทึกลง Google Sheet ไม่สำเร็จ'
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Fetch Latest Shift Row from Sheet
  const handleFetchLatestShift = async () => {
    setIsFetching(true);
    setStatusMessage(null);
    try {
      if (saveMode === 'webhook') {
        if (!webhookUrl) {
          throw new Error('กรุณาระบุ Webhook URL ก่อนทำการดึงข้อมูล');
        }
        const res = await fetchLatestShiftFromWebhook(webhookUrl, shift);
        if (res.success && res.shift) {
          if (onApplyShiftFromSheet) {
            onApplyShiftFromSheet(res.shift);
          }
          setStatusMessage({
            type: 'success',
            text: `ดึงข้อมูลเวรแถวล่าสุด (วันที่ ${res.shift.dayNumber} ${res.shift.month} ${res.shift.yearBE} ผู้สั่งการ: ${res.shift.eoOfficer.name}) มาแสดงบนหน้าเว็บสำเร็จเรียบร้อย!`
          });
        } else {
          throw new Error(res.message || 'ไม่พบข้อมูลแถวใน Google Sheet');
        }
      } else {
        if (!sheetId) {
          throw new Error('กรุณาระบุไฟล์ Google Sheet ก่อนทำการดึงข้อมูล');
        }
        const activeToken = token || (await getAccessToken());
        if (!activeToken) {
          throw new Error('กรุณาเข้าสู่ระบบ Google เพื่อดึงข้อมูล');
        }
        const res = await fetchLatestShiftFromOAuth(activeToken, sheetId, shift);
        if (res.success && res.shift) {
          if (onApplyShiftFromSheet) {
            onApplyShiftFromSheet(res.shift);
          }
          setStatusMessage({
            type: 'success',
            text: `ดึงข้อมูลเวรแถวล่าสุด (วันที่ ${res.shift.dayNumber} ${res.shift.month} ${res.shift.yearBE} ผู้สั่งการ: ${res.shift.eoOfficer.name}) มาแสดงบนหน้าเว็บสำเร็จเรียบร้อย!`
          });
        } else {
          throw new Error(res.message || 'ไม่พบข้อมูลแถวใน Google Sheet');
        }
      }
    } catch (err: any) {
      console.warn('Fetch sheet error:', err);
      setStatusMessage({
        type: 'error',
        text: err.message || 'ไม่สามารถดึงข้อมูลจาก Google Sheet ได้'
      });
    } finally {
      setIsFetching(false);
    }
  };

  const handleFetchMonthlyShifts = async () => {
    setIsLoadingHistory(true);
    setStatusMessage(null);
    try {
      const res = await fetchAllShifts({
        saveMode,
        webhookUrl,
        sheetId,
        accessToken: token,
        baseShift: shift
      });

      if (res.success) {
        setFetchedShifts(res.shifts);
        setAvailableMonths(res.availableMonths);
        setAvailableYears(res.availableYears);
        setHasFetchedHistory(true);
        if (res.shifts.length > 0) {
          setStatusMessage({
            type: 'success',
            text: `ดึงข้อมูลตารางเวรจาก Google Sheet ทั้งหมด ${res.shifts.length} แถว สำเร็จ! สามารถเลือกกรองแยกตามเดือนได้ทันที`
          });
        } else {
          setStatusMessage({
            type: 'info',
            text: 'Google Sheet ยังไม่มีข้อมูลเวรที่บันทึกไว้'
          });
        }
      } else {
        throw new Error(res.message || 'ไม่สามารถดึงข้อมูลเวรจาก Sheet ได้');
      }
    } catch (err: any) {
      console.warn('Fetch all monthly shifts error:', err);
      setStatusMessage({
        type: 'error',
        text: err.message || 'เกิดข้อผิดพลาดในการดึงข้อมูลเวรจาก Sheet'
      });
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleApplyShift = (item: FetchedShiftItem) => {
    if (onApplyShiftFromSheet) {
      onApplyShiftFromSheet(item.shift);
      setAppliedShiftId(item.rowNumber);
      setStatusMessage({
        type: 'success',
        text: `โหลดข้อมูลเวรประจำวัน${item.shift.dayOfWeek.replace(/^วัน/, '')} ที่ ${item.shift.dayNumber} ${item.shift.month} พ.ศ.${item.shift.yearBE} (แถวที่ ${item.rowNumber}) ขึ้นหน้าจอสำเร็จเรียบร้อย!`
      });
      setTimeout(() => setAppliedShiftId(null), 3500);
    }
  };

  const handleCopyLineShift = (item: FetchedShiftItem) => {
    const s = item.shift;
    const cleanDayOfWeek = s.dayOfWeek.startsWith('วัน') ? s.dayOfWeek : `วัน${s.dayOfWeek}`;
    const statusText = s.eoOfficer.status === 'available' ? 'พร้อมปฏิบัติงาน' : s.eoOfficer.status === 'on_duty' ? 'ประจำการ' : 'ออกปฏิบัติงาน';

    let text = `⚡ ข้อมูลเวรแก้กระแสไฟฟ้าขัดข้อง กฟส.ฝาง\n`;
    text += `📅 ${cleanDayOfWeek} ที่ ${s.dayNumber} ${s.month} พ.ศ. ${s.yearBE}\n`;
    text += `⏰ ช่วงเวลา: ${s.timeRange} (${s.shiftName || 'เวรประจำวัน'})\n\n`;
    text += `👮 ผู้สั่งการ (E/O):\n• ${s.eoOfficer.name} (${s.eoOfficer.position || 'พนักงานช่าง'})\n  โทร. ${s.eoOfficer.phone} [${statusText}]\n\n`;
    text += `👷 ชุดช่างแก้ไฟฟ้าขัดข้อง:\n`;
    s.troubleshooters.forEach((t, i) => {
      text += `${i + 1}. ${t.name} (${t.position || 'ช่าง'})\n   รถ: ${t.vehiclePlate || '-'} | โทร. ${t.phone}\n`;
    });
    text += `\n📞 สายด่วน PEA: ${s.peaCallCenter || '1129'} | สนง.กฟส.ฝาง: ${s.mainPhone || '053-453539'}`;

    navigator.clipboard.writeText(text);
    setCopiedLineShiftId(item.rowNumber);
    setTimeout(() => setCopiedLineShiftId(null), 3000);
  };

  const handleExportExcel = (mode: 'filtered' | 'all') => {
    try {
      setIsExportingExcel(true);
      const targetItems = mode === 'filtered' ? filteredShifts : fetchedShifts;
      if (!targetItems || targetItems.length === 0) {
        setStatusMessage({
          type: 'error',
          text: 'ไม่มีข้อมูลเวรสำหรับส่งออกเป็นไฟล์ Excel'
        });
        return;
      }

      const shiftsToExport = targetItems.map((item) => item.shift);
      const monthLabel = selectedMonth !== 'all' ? selectedMonth : undefined;
      const yearLabel = selectedYear !== 'all' ? selectedYear : undefined;

      exportShiftsToExcel(shiftsToExport, {
        selectedMonth: mode === 'filtered' ? monthLabel : undefined,
        selectedYear: mode === 'filtered' ? yearLabel : undefined
      });

      setStatusMessage({
        type: 'success',
        text: `ดาวน์โหลดไฟล์ Excel (.xlsx) จำนวน ${shiftsToExport.length} เวร สำเร็จเรียบร้อย!`
      });
    } catch (err: any) {
      console.error('Export Excel error:', err);
      setStatusMessage({
        type: 'error',
        text: err.message || 'เกิดข้อผิดพลาดในการสร้างไฟล์ Excel'
      });
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportSingleShiftExcel = (item: FetchedShiftItem) => {
    try {
      exportSingleShiftToExcel(item.shift);
      setStatusMessage({
        type: 'success',
        text: `ดาวน์โหลดไฟล์ Excel เวรประจำวัน${item.shift.dayOfWeek.replace(/^วัน/, '')} ที่ ${item.shift.dayNumber} ${item.shift.month} พ.ศ.${item.shift.yearBE} สำเร็จ!`
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err.message || 'เกิดข้อผิดพลาดในการสร้างไฟล์ Excel'
      });
    }
  };

  const handleExportCurrentShiftExcel = () => {
    try {
      exportSingleShiftToExcel(shift);
      setStatusMessage({
        type: 'success',
        text: `ดาวน์โหลดไฟล์ Excel เวรปัจจุบัน (วัน${shift.dayOfWeek.replace(/^วัน/, '')} ที่ ${shift.dayNumber} ${shift.month} พ.ศ.${shift.yearBE}) สำเร็จ!`
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err.message || 'เกิดข้อผิดพลาดในการสร้างไฟล์ Excel'
      });
    }
  };

  const monthCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    fetchedShifts.forEach((item) => {
      const m = item.shift.month;
      if (m) counts[m] = (counts[m] || 0) + 1;
    });
    return counts;
  }, [fetchedShifts]);

  const filteredShifts = useMemo(() => {
    return fetchedShifts.filter((item) => {
      const s = item.shift;
      if (selectedMonth !== 'all' && s.month !== selectedMonth) {
        return false;
      }
      if (selectedYear !== 'all' && String(s.yearBE) !== String(selectedYear)) {
        return false;
      }
      if (historySearchQuery.trim()) {
        const q = historySearchQuery.toLowerCase().trim();
        const eoName = (s.eoOfficer?.name || '').toLowerCase();
        const eoPhone = (s.eoOfficer?.phone || '');
        const shiftName = (s.shiftName || '').toLowerCase();
        const timeRange = (s.timeRange || '').toLowerCase();
        const dayOfWeek = (s.dayOfWeek || '').toLowerCase();
        const fullDate = `${s.dayNumber} ${s.month} ${s.yearBE}`.toLowerCase();
        const tsMatch = s.troubleshooters.some(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.phone.includes(q) ||
            (t.vehiclePlate && t.vehiclePlate.toLowerCase().includes(q))
        );
        if (
          !eoName.includes(q) &&
          !eoPhone.includes(q) &&
          !shiftName.includes(q) &&
          !timeRange.includes(q) &&
          !dayOfWeek.includes(q) &&
          !fullDate.includes(q) &&
          !tsMatch
        ) {
          return false;
        }
      }
      return true;
    });
  }, [fetchedShifts, selectedMonth, selectedYear, historySearchQuery]);

  useEffect(() => {
    if (isOpen && activeTab === 'history' && !hasFetchedHistory && !isLoadingHistory) {
      handleFetchMonthlyShifts();
    }
  }, [isOpen, activeTab]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-white/40 backdrop-blur-sm animate-fade-in">
      <div className="bg-white border border-slate-300 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden text-slate-900">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-emerald-50 via-white to-indigo-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-600 shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                ระบบจัดการตารางเวร Google Sheets
                <span className="px-2 py-0.5 rounded text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-300 font-medium">
                  กฟส.ฝาง
                </span>
              </h2>
              <p className="text-xs text-slate-500">
                บันทึกข้อมูลเวรลงสเปรดชีต และดึงข้อมูลเวรย้อนหลังพร้อมระบบกรองแยกตามเดือน
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Main Navigation Tabs: 1. Save Tab | 2. Pull by Month Tab */}
        <div className="px-6 pt-2 pb-0 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('save')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-lg transition border-b-2 flex items-center gap-2 cursor-pointer ${
                activeTab === 'save'
                  ? 'bg-slate-100 text-emerald-800 border-emerald-500'
                  : 'text-slate-500 hover:text-slate-700 border-transparent hover:bg-slate-100/40'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>บันทึกเวรลง Sheet</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('history');
                if (!hasFetchedHistory && !isLoadingHistory) {
                  handleFetchMonthlyShifts();
                }
              }}
              className={`px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-lg transition border-b-2 flex items-center gap-2 cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-slate-100 text-indigo-800 border-indigo-500'
                  : 'text-slate-500 hover:text-slate-700 border-transparent hover:bg-slate-100/40'
              }`}
            >
              <Calendar className="w-4 h-4 text-indigo-600" />
              <span>ดึงข้อมูลเวรจาก Sheet (กรองแยกเดือน)</span>
              {fetchedShifts.length > 0 && (
                <span className="px-2 py-0.5 text-[11px] rounded-full bg-indigo-50 text-indigo-800 border border-indigo-300 font-semibold">
                  {fetchedShifts.length} เวร
                </span>
              )}
            </button>
          </div>

          {/* Quick refresh if in history tab */}
          {activeTab === 'history' && (
            <button
              type="button"
              onClick={handleFetchMonthlyShifts}
              disabled={isLoadingHistory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-300 text-xs font-medium transition cursor-pointer disabled:opacity-50 mb-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${isLoadingHistory ? 'animate-spin' : ''}`} />
              <span>{isLoadingHistory ? 'กำลังดึงข้อมูล...' : 'รีเฟรชจาก Sheet'}</span>
            </button>
          )}
        </div>

        {/* Sub Header for Save Tab: Mode Selector */}
        {activeTab === 'save' && (
        <div className="px-6 pt-3 pb-0 bg-white flex items-center justify-between border-b border-slate-200">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSaveMode('webhook');
                localStorage.setItem('pea_fang_sheets_save_mode', 'webhook');
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg transition border-b-2 flex items-center gap-1.5 cursor-pointer ${
                saveMode === 'webhook'
                  ? 'bg-slate-100 text-emerald-800 border-emerald-500'
                  : 'text-slate-500 hover:text-slate-700 border-transparent'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>โหมด Webhook (ไม่ต้องล็อกอิน Google)</span>
              <span className="px-1.5 py-0.2 text-[10px] rounded bg-emerald-50 text-emerald-800 border border-emerald-300">
                แนะนำ
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSaveMode('oauth');
                localStorage.setItem('pea_fang_sheets_save_mode', 'oauth');
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg transition border-b-2 flex items-center gap-1.5 cursor-pointer ${
                saveMode === 'oauth'
                  ? 'bg-slate-100 text-purple-800 border-purple-500'
                  : 'text-slate-500 hover:text-slate-700 border-transparent'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>โหมดบัญชี Google (OAuth)</span>
            </button>
          </div>

          {/* Security badge */}
          <div className="pb-1">
            {!isUnlocked ? (
              <button
                type="button"
                onClick={() => {
                  setPasswordError(null);
                  setPasswordInput('');
                  setShowPasswordModal(true);
                  setPendingAction('change');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] bg-amber-50 text-amber-800 hover:bg-amber-50 border border-amber-300 transition cursor-pointer font-medium"
                title="ใส่รหัสผ่านเพื่อปลดล็อคการตั้งค่า Sheet / Webhook"
              >
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                <span>ล็อคตั้งค่า (Admin)</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-300 font-medium">
                  <Unlock className="w-3 h-3" />
                  <span>Admin ปลดล็อคแล้ว</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsUnlocked(false);
                    setIsCustomConfigOpen(false);
                  }}
                  className="text-[11px] text-slate-500 hover:text-slate-700 underline cursor-pointer"
                >
                  ล็อค
                </button>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Content Body */}
        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Status Message */}
          {statusMessage && (
            <div
              className={`p-3.5 rounded-xl text-xs sm:text-sm flex items-start gap-2.5 border ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : statusMessage.type === 'error'
                  ? 'bg-red-50 border-red-300 text-red-800'
                  : 'bg-blue-50 border-blue-300 text-blue-800'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 space-y-2">
                <p className="font-medium">{statusMessage.text}</p>
                {statusMessage.text.includes('doGet') && (
                  <div className="mt-2 p-3 bg-white rounded-lg border border-red-300 text-xs space-y-2 text-slate-600">
                    <div className="font-semibold text-amber-800 flex items-center gap-1.5">
                      <span>💡 วิธีแก้ไขให้ดึงข้อมูลได้ (ทำเพียง 1 นาที):</span>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-slate-600">
                      <li>เปิด Google Sheet ➔ เมนูด้านบนเลือก <strong>ส่วนขยาย (Extensions)</strong> ➔ <strong>Apps Script</strong></li>
                      <li>ลบโค้ดเดิมแล้ววาง <strong>โค้ด Apps Script ตัวเต็ม</strong> (มีทั้งบันทึกและดึงข้อมูลแยกเดือน)</li>
                      <li>กดปุ่ม <strong>ทำให้ใช้งานได้ (Deploy)</strong> ➔ <strong>จัดการการทำให้ใช้งานได้ (Manage deployments)</strong></li>
                      <li>กดไอคอน <strong>ดินสอ (แก้ไข)</strong> ➔ ตรงช่องเวอร์ชันเลือก <strong>"เวอร์ชันใหม่ (New version)"</strong> แล้วกด <strong>ทำให้ใช้งานได้</strong></li>
                    </ol>
                    <button
                      type="button"
                      onClick={handleCopyScript}
                      className="mt-1 px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded font-medium inline-flex items-center gap-1.5 cursor-pointer shadow transition"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedScript ? 'คัดลอกโค้ด Script แล้ว!' : 'คลิกเพื่อคัดลอกโค้ด Apps Script ตัวเต็ม'}
                    </button>
                  </div>
                )}
                {statusMessage.url && (
                  <a
                    href={statusMessage.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-800 underline mt-1"
                  >
                    เปิดดูไฟล์ใน Google Sheets <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* TAB 1: SAVE SHIFT VIEW */}
          {activeTab === 'save' && (
            <>
              {/* MODE 1: WEBHOOK (NO LOGIN FOR ANY USER) */}
              {saveMode === 'webhook' && (
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-600 uppercase tracking-wider flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5" />
                  ระบบส่งข้อมูลอัตโนมัติ (Google Apps Script Webhook)
                </span>
                <button
                  type="button"
                  onClick={() => setShowScriptGuide(!showScriptGuide)}
                  className="text-xs text-purple-800 hover:text-purple-800 flex items-center gap-1 underline cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  {showScriptGuide ? 'ซ่อนวิธีติดตั้งโค้ด' : 'วิธีรับ Webhook URL (ทำครั้งเดียว)'}
                </button>
              </div>

              {webhookUrl ? (
                <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="text-xs font-semibold text-emerald-800">
                        เชื่อมต่อ Webhook พร้อมใช้งานแล้ว (สมาชิกทุกคนกดบันทึกได้ทันที)
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono truncate bg-white px-2.5 py-1.5 rounded border border-slate-200">
                    {webhookUrl}
                  </div>
                  <div className="flex items-center justify-between pt-1 text-xs">
                    <button
                      type="button"
                      onClick={handleRequestConfig}
                      className="text-purple-800 hover:text-purple-800 underline flex items-center gap-1 cursor-pointer"
                    >
                      {!isUnlocked && <Lock className="w-3 h-3 text-amber-600" />}
                      <span>เปลี่ยน Webhook URL (ต้องใช้รหัส Admin)</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-white rounded-lg border border-amber-300 space-y-3 text-center">
                  <p className="text-xs text-amber-800">
                    ยังไม่ได้ตั้งค่า Webhook URL (เมื่อตั้งค่าแล้ว คนอื่นในทีมทุกคนจะกดบันทึกได้เลยโดยไม่ต้องล็อกอิน Google)
                  </p>
                  <button
                    type="button"
                    onClick={handleRequestConfig}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition cursor-pointer shadow-md inline-flex items-center gap-1.5"
                  >
                    {!isUnlocked && <Lock className="w-3.5 h-3.5" />}
                    <span>ตั้งค่า Webhook URL ของ Google Sheet</span>
                  </button>
                </div>
              )}

              {/* Webhook Config Input */}
              {isCustomConfigOpen && (
                <div className="p-3.5 bg-white rounded-lg border border-purple-300 space-y-2.5 mt-2 animate-in fade-in">
                  <div className="flex items-center justify-between text-xs">
                    <label className="text-purple-800 font-medium flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-amber-600" />
                      วาง Google Apps Script Web App URL:
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCustomConfigOpen(false)}
                      className="text-slate-500 hover:text-slate-700 text-[11px]"
                    >
                      ยกเลิก
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={inputWebhookUrl}
                      onChange={(e) => setInputWebhookUrl(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="flex-1 bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:border-purple-500 focus:outline-none font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleSaveWebhookConfig}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold transition cursor-pointer shadow-md"
                    >
                      บันทึก
                    </button>
                  </div>
                </div>
              )}

              {/* Apps Script Guide Accordion */}
              {showScriptGuide && (
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3 text-xs animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-600" />
                      วิธีรับ Webhook URL จาก Google Sheet (ทำแค่ 1 นาที):
                    </h4>
                    <button
                      type="button"
                      onClick={handleCopyScript}
                      className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-medium flex items-center gap-1 transition"
                    >
                      {copiedScript ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-800" /> คัดลอกแล้ว!
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> คัดลอกโค้ด Script
                        </>
                      )}
                    </button>
                  </div>

                  <ol className="list-decimal list-inside space-y-1.5 text-slate-600">
                    <li>เปิด Google Sheet ของคุณ ➔ เมนูด้านบนเลือก <strong>ส่วนขยาย (Extensions)</strong> ➔ <strong>Apps Script</strong></li>
                    <li>ลบโค้ดเดิมออกทั้งหมด แล้ว<strong>วางโค้ด Script</strong> ที่คัดลอกไป (เวอร์ชันใหม่มีระบบแมปหัวตาราง 22 คอลัมน์อัตโนมัติ)</li>
                    <li>กดปุ่มสีน้ำเงินมุมขวาบน <strong>ทำให้ใช้งานได้ (Deploy)</strong> ➔ <strong>การทำให้ใช้งานได้ใหม่ (New deployment)</strong>
                      <span className="block text-[11px] text-amber-800 mt-0.5 ml-4">
                        (หรือหากมี deployment เดิมอยู่แล้ว: กด <strong>จัดการการทำให้ใช้งานได้</strong> ➔ รูปดินสอ ➔ ตรงเวอร์ชันเลือก <strong>"เวอร์ชันใหม่"</strong> ➔ บันทึก)
                      </span>
                    </li>
                    <li>เลือกประเภท <strong>เว็บแอป (Web app)</strong> ➔ เลือกผู้มีสิทธิ์เข้าถึง: <strong>"ทุกคน (Anyone)"</strong></li>
                    <li>กด <strong>ทำให้ใช้งานได้</strong> ➔ คัดลอก <strong>URL ของเว็บแอป (Web app URL)</strong> มาวางในช่องด้านบน</li>
                  </ol>
                  <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-[11px] text-amber-800">
                    💡 <strong>หมายเหตุสำคัญ:</strong> หากใน Sheet เคยมีปัญหาข้อมูลลงผิดช่อง (เช่น คำว่า "ประจำการ" ไปโผล่ในช่องชื่อชุดแก้ไฟ 1) เกิดจากโค้ดเดิมก่อนหน้าคอลัมน์ไม่ตรงกัน เมื่อวางโค้ดใหม่นี้แล้ว ข้อมูลทุกช่องจะลงตรง 100% ตามหัวตารางจริง
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE 2: DIRECT GOOGLE AUTH (OAUTH) */}
          {saveMode === 'oauth' && (
            <>
              {/* 1. Google Authentication Section */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    1. สถานะการเชื่อมต่อบัญชี Google
                  </span>
                  {user && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-600 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5" /> เชื่อมต่อแล้ว
                    </span>
                  )}
                </div>

                {!user ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <p className="text-xs text-slate-600">
                      เข้าสู่ระบบเพื่ออนุญาตให้แอปพลิเคชันสร้างและบันทึกข้อมูลลง Google Sheet ในบัญชีของคุณ
                    </p>
                    <button
                      type="button"
                      onClick={handleSignIn}
                      disabled={isSigningIn}
                      className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 font-medium text-xs sm:text-sm shadow-md transition cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 48 48">
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                      <span>{isSigningIn ? 'กำลังเข้าสู่ระบบ...' : 'Sign in with Google'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between bg-white p-3 rounded-lg border border-slate-200">
                    <div className="flex items-center gap-3">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'Google User'}
                          className="w-9 h-9 rounded-full border border-slate-300"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-purple-100 text-purple-800 flex items-center justify-center font-bold text-sm">
                          {user.displayName?.charAt(0) || 'U'}
                        </div>
                      )}
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{user.displayName || 'ผู้ใช้งาน Google'}</div>
                        <div className="text-xs text-slate-500">{user.email}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="px-2.5 py-1.5 rounded-lg text-xs bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-red-800 transition flex items-center gap-1 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>ออกจากระบบ</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 2. Target Spreadsheet Configuration */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
                  2. ไฟล์ Google Sheet ปลายทาง
                </span>

                {sheetId ? (
                  <div className="space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-emerald-50 border border-emerald-300 rounded-lg">
                      <div className="flex items-center gap-2.5 overflow-hidden">
                        <FileSpreadsheet className="w-5 h-5 text-emerald-600 shrink-0" />
                        <div className="truncate">
                          <div className="text-sm font-bold text-emerald-800 truncate">
                            {sheetTitle || 'ตารางเวรแก้ไฟฟ้าขัดข้อง กฟส.ฝาง'}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">ID: {sheetId}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={`https://docs.google.com/spreadsheets/d/${sheetId}/edit`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 shadow transition"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>เปิด Sheet</span>
                        </a>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleRequestConfig}
                        className="text-xs text-purple-800 hover:text-purple-800 underline flex items-center gap-1.5 cursor-pointer"
                      >
                        {!isUnlocked && <Lock className="w-3.5 h-3.5 text-amber-600" />}
                        <span>เปลี่ยนไฟล์หรือใส่ Sheet ID อื่น (ต้องใช้รหัสผ่าน)</span>
                      </button>
                      
                      {isUnlocked && (
                        <button
                          type="button"
                          onClick={handleCreateNewSheet}
                          disabled={isCreatingSheet || !user}
                          className="text-xs text-emerald-600 hover:text-emerald-800 underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>สร้างไฟล์ Sheet ใหม่</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-4 px-2 space-y-3">
                    <p className="text-xs text-slate-500">ยังไม่มีไฟล์ Google Sheet เชื่อมต่ออยู่</p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={!user || isCreatingSheet}
                        onClick={handleCreateNewSheet}
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 shadow transition disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{isCreatingSheet ? 'กำลังสร้างไฟล์...' : 'สร้าง Google Sheet ใหม่ทันที'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!user}
                        onClick={handleRequestConfig}
                        className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium border border-slate-300 transition disabled:opacity-50 cursor-pointer"
                      >
                        ระบุลิงก์ Google Sheet ที่มีอยู่
                      </button>
                    </div>
                  </div>
                )}

                {/* Custom URL/ID Input Box */}
                {isCustomConfigOpen && (
                  <div className="p-3.5 bg-white rounded-lg border border-purple-300 space-y-2 mt-2 animate-in fade-in">
                    <div className="flex items-center justify-between text-xs">
                      <label className="text-purple-800 font-medium flex items-center gap-1.5">
                        <Key className="w-3.5 h-3.5 text-amber-600" />
                        วางลิงก์หรือ Spreadsheet ID ของ Google Sheet:
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsCustomConfigOpen(false)}
                        className="text-slate-500 hover:text-slate-700 text-[11px]"
                      >
                        ยกเลิก
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={inputSheetIdOrUrl}
                        onChange={(e) => setInputSheetIdOrUrl(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/1A2B3C... หรือ ID"
                        className="flex-1 bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:border-purple-500 focus:outline-none font-mono"
                      />
                      <button
                        type="button"
                        onClick={handleConnectExistingSheet}
                        disabled={isSaving}
                        className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-semibold transition cursor-pointer shadow-md"
                      >
                        เชื่อมต่อ
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* 3. Shift Preview Summary */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
                ข้อมูลตารางเวรที่จะถูกบันทึกลง Sheet
              </span>
              <span className="text-[11px] text-emerald-600 font-medium">
                เวลาไทย: {getBangkokTimestamp()}
              </span>
            </div>
            <div className="bg-white rounded-lg p-3 border border-slate-200 text-xs space-y-2.5 font-mono">
              <div className="flex flex-wrap items-center justify-between gap-2 text-amber-800 font-sans font-semibold border-b border-slate-200 pb-2">
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  วัน{shift.dayOfWeek.replace(/^วัน/, '')} ที่ {shift.dayNumber} {shift.month} พ.ศ.{shift.yearBE}
                </span>
                <span className="text-purple-800">
                  {shift.timeRange}
                </span>
              </div>
              <div className="text-slate-600 font-sans flex items-center gap-1.5">
                <UserIcon className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                <span>
                  <strong>ผู้สั่งการ E/O:</strong> {shift.eoOfficer.name} ({shift.eoOfficer.position || 'พนักงานช่าง'}) โทร. {shift.eoOfficer.phone}
                </span>
              </div>
              <div className="text-slate-500 font-sans text-[11px] pl-5 space-y-0.5">
                <div>
                  <strong>ชุดแก้ไฟ:</strong> {shift.troubleshooters.map((t, i) => `${i + 1}. ${t.name} (${t.position}) ${t.phone}`).join(' | ') || 'ไม่มี'}
                </div>
                <div className="text-slate-500 text-[10px]">
                  * ข้อมูลจะถูกจัดรูปแบบ 22 คอลัมน์ตรงตามหัวตาราง Google Sheet อัตโนมัติ
                </div>
              </div>
            </div>
          </div>
        </>
      )}

        {/* TAB 2: MONTHLY SHIFTS FILTER VIEW */}
        {activeTab === 'history' && (
          <div className="space-y-4">
            {/* Filter Controls Bar */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3 shadow-inner">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-indigo-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-indigo-600" />
                  กรองข้อมูลเวรแยกตามเดือนและปี
                </span>
                <div className="flex items-center gap-2">
                  {(selectedMonth !== 'all' || selectedYear !== 'all' || historySearchQuery) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMonth('all');
                        setSelectedYear('all');
                        setHistorySearchQuery('');
                      }}
                      className="text-xs text-indigo-800 hover:text-indigo-800 underline cursor-pointer"
                    >
                      ล้างตัวกรอง
                    </button>
                  )}
                </div>
              </div>

              {/* Filters Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {/* Month Dropdown */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    📅 เลือกเดือน
                  </label>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none cursor-pointer"
                  >
                    <option value="all">
                      📅 ทุกเดือน (ทั้งหมด {fetchedShifts.length} เวร)
                    </option>
                    {THAI_MONTHS.map((m) => {
                      const count = monthCounts[m] || 0;
                      return (
                        <option key={m} value={m}>
                          {m} {count > 0 ? `(${count} เวร)` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Year Dropdown */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    📆 เลือกปี พ.ศ.
                  </label>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none cursor-pointer"
                  >
                    <option value="all">ทุกปี</option>
                    {availableYears.length > 0 ? (
                      availableYears.map((y) => (
                        <option key={y} value={String(y)}>
                          พ.ศ. {y}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="2568">พ.ศ. 2568</option>
                        <option value="2569">พ.ศ. 2569</option>
                        <option value="2570">พ.ศ. 2570</option>
                      </>
                    )}
                  </select>
                </div>

                {/* Quick Search Input */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    🔍 ค้นหา (ชื่อ/เบอร์/ผลัด/รถ)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={historySearchQuery}
                      onChange={(e) => setHistorySearchQuery(e.target.value)}
                      placeholder="พิมพ์เพื่อค้นหา..."
                      className="w-full bg-white border border-slate-300 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                  </div>
                </div>
              </div>
            </div>

            {/* Monthly Shift Results Section */}
            <div className="space-y-3">
              {/* Excel Export Action Card */}
              {hasFetchedHistory && fetchedShifts.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-gradient-to-r from-emerald-50 via-white to-teal-50 border border-emerald-300 shadow-sm">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-300 shrink-0">
                      <FileSpreadsheet className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <span>ส่งออกข้อมูลเวรเป็นไฟล์ Excel (.xlsx)</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-50 text-emerald-800 font-semibold border border-emerald-300">
                          Microsoft Excel
                        </span>
                      </h4>
                      <p className="text-[11px] text-slate-600">
                        ดาวน์โหลดข้อมูลเวรที่ดึงจาก Google Sheet จัดเรียงคอลัมน์มาตรฐาน กฟส.ฝาง ครบทุกหัวข้อ
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleExportExcel('filtered')}
                      disabled={filteredShifts.length === 0 || isExportingExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs sm:text-sm shadow-md shadow-slate-900/10 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      title="ดาวน์โหลดข้อมูลเวรที่กรองอยู่เป็นไฟล์ Excel"
                    >
                      <Download className="w-4 h-4" />
                      <span>
                        {selectedMonth !== 'all'
                          ? `ดาวน์โหลด Excel (เดือน${selectedMonth} ${filteredShifts.length} เวร)`
                          : `ดาวน์โหลด Excel (${filteredShifts.length} เวร)`}
                      </span>
                    </button>

                    {(selectedMonth !== 'all' || selectedYear !== 'all' || historySearchQuery) &&
                      fetchedShifts.length > filteredShifts.length && (
                        <button
                          type="button"
                          onClick={() => handleExportExcel('all')}
                          disabled={fetchedShifts.length === 0 || isExportingExcel}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-medium transition cursor-pointer disabled:opacity-50"
                          title="ดาวน์โหลดข้อมูลเวรทั้งหมดทุกเดือนเป็นไฟล์ Excel"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-600" />
                          <span>ดาวน์โหลดทั้งหมด ({fetchedShifts.length} เวร)</span>
                        </button>
                      )}
                  </div>
                </div>
              )}

              {/* Result header */}
              <div className="flex items-center justify-between px-1">
                <div className="text-xs text-slate-600 font-medium flex items-center gap-1.5">
                  <span>
                    พบข้อมูลทั้งหมด <strong className="text-indigo-600 font-bold">{filteredShifts.length}</strong> เวร
                  </span>
                  {selectedMonth !== 'all' && (
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-300 text-[11px]">
                      เดือน{selectedMonth}
                    </span>
                  )}
                  {selectedYear !== 'all' && (
                    <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-300 text-[11px]">
                      พ.ศ. {selectedYear}
                    </span>
                  )}
                </div>
                {sheetId && (
                  <a
                    href={`https://docs.google.com/spreadsheets/d/${sheetId}/edit`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-slate-500 hover:text-indigo-800 flex items-center gap-1 underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    เปิดดูทั้งไฟล์ Sheet
                  </a>
                )}
              </div>

              {/* Loading State */}
              {isLoadingHistory && (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin mx-auto" />
                  <p className="text-sm font-medium text-indigo-800">
                    กำลังดึงข้อมูลเวรทั้งหมดจาก Google Sheet...
                  </p>
                  <p className="text-xs text-slate-500">
                    กำลังอ่านและจัดหมวดหมู่ข้อมูลเวรแยกตามเดือน
                  </p>
                </div>
              )}

              {/* Initial Empty / Not Yet Fetched State */}
              {!hasFetchedHistory && !isLoadingHistory && (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-300 text-indigo-600 flex items-center justify-center mx-auto shadow-lg">
                    <Calendar className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900">
                      ดึงข้อมูลเวรทั้งหมดจาก Google Sheet
                    </h4>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      กดปุ่มด้านล่างเพื่อโหลดตารางเวรทั้งหมดจาก Sheet สามารถเลือกดูย้อนหลัง กรองแยกเดือน และคลิกนำเวรนั้นกลับมาแสดงบนหน้าเว็บได้ทันที
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleFetchMonthlyShifts}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-indigo-950/50 transition cursor-pointer inline-flex items-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>เริ่มดึงข้อมูลเวรจาก Sheet</span>
                  </button>
                </div>
              )}

              {/* Fetched but No Match State */}
              {hasFetchedHistory && !isLoadingHistory && filteredShifts.length === 0 && (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <AlertCircle className="w-8 h-8 text-amber-600 mx-auto" />
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900">
                      ไม่พบข้อมูลเวรตามเงื่อนไขที่เลือก
                    </h4>
                    <p className="text-xs text-slate-500">
                      {selectedMonth !== 'all' ? `ยังไม่มีการบันทึกเวรในเดือน${selectedMonth}` : 'ไม่พบข้อมูลเวรที่ตรงกับคำค้นหา'}
                    </p>
                  </div>
                  {(selectedMonth !== 'all' || selectedYear !== 'all' || historySearchQuery) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMonth('all');
                        setSelectedYear('all');
                        setHistorySearchQuery('');
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer transition"
                    >
                      แสดงเวรทั้งหมด ({fetchedShifts.length} เวร)
                    </button>
                  )}
                </div>
              )}

              {/* List of Filtered Shift Cards */}
              {hasFetchedHistory && !isLoadingHistory && filteredShifts.length > 0 && (
                <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
                  {filteredShifts.map((item) => {
                    const s = item.shift;
                    const isApplied = appliedShiftId === item.rowNumber;
                    const isCopied = copiedLineShiftId === item.rowNumber;
                    const eoStatusThai =
                      s.eoOfficer.status === 'available'
                        ? 'พร้อมปฏิบัติงาน'
                        : s.eoOfficer.status === 'on_duty'
                        ? 'ประจำการ'
                        : 'ออกปฏิบัติงาน';

                    return (
                      <div
                        key={`shift-row-${item.rowNumber}`}
                        className={`bg-white/40 border rounded-xl p-4 transition space-y-3 ${
                          isApplied
                            ? 'border-emerald-500 bg-emerald-50'
                            : 'border-slate-200 hover:border-indigo-300 hover:bg-white'
                        }`}
                      >
                        {/* Card Top Row: Date, Shift and Row badge */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs sm:text-sm font-bold text-amber-800 flex items-center gap-1.5">
                              <Calendar className="w-4 h-4 text-amber-600" />
                              วัน{s.dayOfWeek.replace(/^วัน/, '')} ที่ {s.dayNumber} {s.month} พ.ศ.{s.yearBE}
                            </span>
                            <span className="px-2 py-0.5 rounded text-[11px] bg-purple-50 text-purple-800 border border-purple-200 font-medium">
                              {s.timeRange} {s.shiftName ? `(${s.shiftName})` : ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-300">
                              แถวที่ {item.rowNumber}
                            </span>
                          </div>
                        </div>

                        {/* Card Middle: Officer & Troubleshooters Grid */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          {/* EO Officer Column */}
                          <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1">
                            <div className="text-slate-500 text-[11px] font-medium flex items-center gap-1 text-indigo-800">
                              <UserIcon className="w-3 h-3 text-indigo-600" />
                              <span>ผู้สั่งการ (E/O):</span>
                            </div>
                            <div className="font-semibold text-slate-900">
                              {s.eoOfficer.name}
                            </div>
                            <div className="text-slate-500 text-[11px] flex items-center gap-2">
                              <span>ตำแหน่ง: {s.eoOfficer.position || 'พนักงานช่าง'}</span>
                              <span>•</span>
                              <span className="text-emerald-600 flex items-center gap-1">
                                <Phone className="w-3 h-3" />
                                {s.eoOfficer.phone}
                              </span>
                            </div>
                            <div className="pt-0.5">
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-300">
                                สถานะ: {eoStatusThai}
                              </span>
                            </div>
                          </div>

                          {/* Troubleshooter Teams Column */}
                          <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1.5">
                            <div className="text-slate-500 text-[11px] font-medium flex items-center gap-1 text-indigo-800">
                              <Truck className="w-3 h-3 text-indigo-600" />
                              <span>ชุดช่างแก้ไฟฟ้าขัดข้อง (3 ชุด):</span>
                            </div>
                            <div className="space-y-1 text-[11px]">
                              {s.troubleshooters.slice(0, 3).map((t, idx) => (
                                <div key={idx} className="flex items-center justify-between text-slate-600">
                                  <span className="truncate pr-2">
                                    {idx + 1}. {t.name}
                                  </span>
                                  <span className="text-slate-500 text-[10px] font-mono shrink-0">
                                    {t.vehiclePlate ? `[${t.vehiclePlate}]` : ''} {t.phone}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Card Action Buttons */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200">
                          <div className="text-[11px] text-slate-500">
                            {s.notes && <span>หมายเหตุ: {s.notes}</span>}
                          </div>
                          <div className="flex items-center gap-2">
                            {/* Copy LINE message button */}
                            <button
                              type="button"
                              onClick={() => handleCopyLineShift(item)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-medium transition cursor-pointer"
                              title="คัดลอกข้อความ LINE ประจำเวรนี้"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>คัดลอก LINE แล้ว!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>คัดลอก LINE</span>
                                </>
                              )}
                            </button>

                            {/* Download Single Shift Excel */}
                            <button
                              type="button"
                              onClick={() => handleExportSingleShiftExcel(item)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-medium transition cursor-pointer"
                              title="ดาวน์โหลดข้อมูลเวรวันนี้เป็นไฟล์ Excel (.xlsx)"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="hidden sm:inline">Excel</span>
                            </button>

                            {/* Load / Apply to Web Page Button */}
                            <button
                              type="button"
                              onClick={() => handleApplyShift(item)}
                              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-md transition cursor-pointer ${
                                isApplied
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-950/50'
                              }`}
                              title="นำเวรนี้ไปแสดงผลบนหน้าจอหลักของเว็บ"
                            >
                              {isApplied ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>โหลดเวรนี้แล้ว</span>
                                </>
                              ) : (
                                <>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                  <span>⚡ โหลดเวรนี้ขึ้นหน้าเว็บ</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs sm:text-sm font-medium transition cursor-pointer"
            >
              ปิด
            </button>

            {/* Pull Latest Row Button */}
            <button
              type="button"
              disabled={saveMode === 'webhook' ? !webhookUrl || isFetching || isSaving : !user || !sheetId || isFetching || isSaving}
              onClick={handleFetchLatestShift}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-100 hover:bg-purple-100 text-purple-800 border border-purple-300 text-xs sm:text-sm font-medium transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
              title="ดึงข้อมูลแถวล่าสุดจาก Google Sheet มาอัปเดตแสดงผลบนหน้าจอทันที"
            >
              <RefreshCw className={`w-4 h-4 text-purple-800 ${isFetching ? 'animate-spin' : ''}`} />
              <span>{isFetching ? 'กำลังดึง...' : 'ดึงแถวล่าสุดจาก Sheet'}</span>
            </button>
          </div>

          {activeTab === 'save' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCurrentShiftExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs sm:text-sm font-medium transition cursor-pointer"
                title="ดาวน์โหลดข้อมูลเวรปัจจุบันเป็นไฟล์ Excel (.xlsx)"
              >
                <Download className="w-4 h-4 text-emerald-600" />
                <span>ดาวน์โหลดเวรวันนี้เป็น Excel</span>
              </button>

              <button
                type="button"
                disabled={saveMode === 'webhook' ? !webhookUrl || isSaving || isFetching : !user || !sheetId || isSaving || isFetching}
                onClick={handleOpenConfirm}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-slate-900/10 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>กำลังบันทึกลง Sheet...</span>
                  </>
                ) : (
                  <>
                    <FileSpreadsheet className="w-4 h-4 text-emerald-800" />
                    <span>บันทึกตารางเวรนี้ลง Google Sheet</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportExcel('filtered')}
                disabled={filteredShifts.length === 0 || isExportingExcel}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-slate-900/10 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                title="ส่งออกรายการเวรที่กรองอยู่เป็นไฟล์ Excel"
              >
                <Download className="w-4 h-4" />
                <span>ดาวน์โหลดเป็นไฟล์ Excel (.xlsx)</span>
              </button>

              <button
                type="button"
                onClick={handleFetchMonthlyShifts}
                disabled={isLoadingHistory}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-medium text-xs sm:text-sm transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                <span>{isLoadingHistory ? 'กำลังโหลด...' : 'รีเฟรช'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Explicit User Confirmation Dialog */}
      {showConfirmDialog && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-50 backdrop-blur-md animate-fade-in">
          <div className="bg-white border border-emerald-300 rounded-xl p-6 max-w-md w-full shadow-xl space-y-4">
            <div className="flex items-center gap-3 text-emerald-600">
              <div className="p-2.5 rounded-full bg-emerald-50 border border-emerald-300">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-slate-900">ยืนยันการบันทึกข้อมูลลง Google Sheet</h3>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              คุณต้องการเพิ่มแถวข้อมูลตารางเวรประจำ{' '}
              <strong className="text-amber-800">
                วัน{shift.dayOfWeek}ที่ {shift.dayNumber} {shift.month} {shift.yearBE}
              </strong>{' '}
              ไปยัง Google Sheet ใช่หรือไม่?
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmDialog(false)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs sm:text-sm font-medium transition cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleExecuteSave}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold shadow-md transition cursor-pointer flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>ยืนยันบันทึกข้อมูล</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Password Prompt Modal */}
      {showPasswordModal && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-slate-50 backdrop-blur-md animate-in fade-in">
          <div className="bg-white border border-purple-300 rounded-2xl p-6 max-w-md w-full shadow-xl space-y-5 text-slate-900 relative">
            <div className="flex items-center gap-3 text-purple-800">
              <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-300 text-amber-600">
                <Lock className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">ระบบรักษาความปลอดภัย Google Sheet</h3>
                <p className="text-xs text-slate-500">ป้องกันการเปลี่ยนไฟล์หรือแก้ไข Sheet โดยไม่ตั้งใจ</p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-slate-600">
              กรุณาระบุรหัสผ่านผู้ดูแลระบบ (Admin Passcode) เพื่อแก้ไขการตั้งค่า Sheet หรือ Webhook:
            </p>

            <form onSubmit={handleVerifyPassword} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-purple-800">
                  รหัสผ่านผู้ดูแลระบบ:
                </label>
                <div className="relative">
                  <input
                    type={showPasswordText ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => {
                      setPasswordInput(e.target.value);
                      if (passwordError) setPasswordError(null);
                    }}
                    placeholder="ระบุรหัสผ่านผู้ดูแลระบบ"
                    autoFocus
                    className="w-full bg-slate-50 border border-purple-300 focus:border-purple-400 rounded-xl px-4 py-2.5 pr-10 text-sm text-slate-900 focus:outline-none tracking-wider"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswordText(!showPasswordText)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900"
                  >
                    {showPasswordText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {passwordError && (
                  <p className="text-xs text-rose-600 flex items-center gap-1 mt-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{passwordError}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowPasswordModal(false);
                    setPasswordInput('');
                    setPasswordError(null);
                    setPendingAction(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs sm:text-sm font-medium transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-slate-900/10 transition cursor-pointer flex items-center gap-1.5"
                >
                  <Key className="w-4 h-4 text-amber-800" />
                  <span>ปลดล็อค</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
