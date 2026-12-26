import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Search,
  Zap,
  PhoneCall,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  Building2,
  Calendar,
  Sparkles,
  Info,
  UserCheck,
  Plus
} from 'lucide-react';
import { Header } from './components/Header';
import { QuickActionStrip } from './components/QuickActionStrip';
import { EOCard } from './components/EOCard';
import { TroubleshooterCard } from './components/TroubleshooterCard';
import { LineShareModal } from './components/LineShareModal';
import { ShiftPosterModal } from './components/ShiftPosterModal';
import { EditShiftModal } from './components/EditShiftModal';
import { SafetyGuideModal } from './components/SafetyGuideModal';
import { FangSubstationInfo } from './components/FangSubstationInfo';
import { PersonnelDirectoryModal } from './components/PersonnelDirectoryModal';
import { GoogleSheetsModal } from './components/GoogleSheetsModal';
import {
  ShiftInfo,
  DutyOfficer,
  PersonnelMember,
  ShiftPreset
} from './types';
import {
  INITIAL_SHIFT_DATA,
  DEFAULT_PERSONNEL_DIRECTORY
} from './data/initialData';
import { formatLineMessage, copyTextToClipboard, getBangkokCurrentDate, isRemovedPersonnel } from './utils/helpers';
import { fetchLatestShiftFromWebhook, fetchLatestShiftFromOAuth } from './services/googleSheetsService';
import { exportSingleShiftToExcel } from './services/excelService';
import { getAccessToken } from './services/googleAuth';
import { getActiveWebhookUrl, getActiveSheetId, getActiveSaveMode } from './config/sheetsConfig';

export default function App() {
  // Load persistent shift data or initial
  const [shift, setShift] = useState<ShiftInfo>(() => {
    const saved = localStorage.getItem('pea_fang_shift_data');
    if (saved) {
      try {
        const parsed: ShiftInfo = JSON.parse(saved);
        let modified = false;

        if (isRemovedPersonnel(parsed.eoOfficer?.name)) {
          parsed.eoOfficer = { ...INITIAL_SHIFT_DATA.eoOfficer };
          modified = true;
        }

        if (parsed.troubleshooters && Array.isArray(parsed.troubleshooters)) {
          const originalLen = parsed.troubleshooters.length;
          parsed.troubleshooters = parsed.troubleshooters.filter(
            (ts) => !isRemovedPersonnel(ts.name)
          );
          if (parsed.troubleshooters.length !== originalLen) {
            modified = true;
          }
          if (parsed.troubleshooters.length === 0) {
            parsed.troubleshooters = [...INITIAL_SHIFT_DATA.troubleshooters];
            modified = true;
          }
        }

        if (modified) {
          localStorage.setItem('pea_fang_shift_data', JSON.stringify(parsed));
        }
        return parsed;
      } catch (e) {
        console.error('Failed to parse saved shift', e);
      }
    }
    const todayBangkok = getBangkokCurrentDate();
    return {
      ...INITIAL_SHIFT_DATA,
      dayOfWeek: todayBangkok.dayOfWeek,
      dayNumber: todayBangkok.dayNumber,
      month: todayBangkok.month,
      yearBE: todayBangkok.yearBE
    };
  });

  // Load persistent personnel directory or default with seamless sync and exact 4 E/O enforcement
  const [personnelList, setPersonnelList] = useState<PersonnelMember[]>(() => {
    const saved = localStorage.getItem('pea_fang_personnel_directory');
    const allowedEoNames = [
      'กอบชัย จิตต์มโน',
      'กฤตพัส ธรรมชัย',
      'วัฒนพงศ์ ชมภูคำ',
      'ณัฐพงค์ อินทร์ไชย'
    ];

    if (saved) {
      try {
        const parsed: PersonnelMember[] = JSON.parse(saved);
        // Merge missing default personnel into existing saved list
        const existingNames = new Set(parsed.map((p) => p.name.trim()));
        const missingDefaults = DEFAULT_PERSONNEL_DIRECTORY.filter(
          (def) => !existingNames.has(def.name.trim())
        );

        let combined = [...parsed, ...missingDefaults].filter(
          (m) => !isRemovedPersonnel(m.name)
        );

        // Ensure ONLY the 4 specified officers have defaultRole === 'eo'
        combined = combined.map((member) => {
          const isAllowedEo = allowedEoNames.some((eoName) => member.name.includes(eoName));
          if (isAllowedEo) {
            return { ...member, defaultRole: 'eo' as const, note: 'ผู้สั่งการ E/O' };
          } else if (member.defaultRole === 'eo' || member.defaultRole === 'both') {
            return { ...member, defaultRole: 'troubleshooter' as const, note: member.note?.includes('E/O') ? 'พนักงานช่าง' : member.note };
          }
          return member;
        });

        localStorage.setItem('pea_fang_personnel_directory', JSON.stringify(combined));
        return combined;
      } catch (e) {
        console.error('Failed to parse saved personnel directory', e);
      }
    }
    return DEFAULT_PERSONNEL_DIRECTORY;
  });

  // Modals state
  const [isLineModalOpen, setIsLineModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isSheetsModalOpen, setIsSheetsModalOpen] = useState(false);
  const [isSafetyModalOpen, setIsSafetyModalOpen] = useState(false);
  const [isDirectoryModalOpen, setIsDirectoryModalOpen] = useState(false);

  // Quick action feedback & Auto-Sync
  const [copiedQuick, setCopiedQuick] = useState(false);
  const [isFetchingSheet, setIsFetchingSheet] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(() => {
    return localStorage.getItem('pea_fang_last_sheet_sync') || null;
  });
  const [syncToast, setSyncToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Core Sync Function: fetch latest row from Google Sheet
  const syncShiftFromGoogleSheet = useCallback(async (isSilent = false) => {
    const saveMode = getActiveSaveMode();
    const webhookUrl = getActiveWebhookUrl();
    const sheetId = getActiveSheetId();

    // If configuration is missing
    if (saveMode === 'webhook' && !webhookUrl) {
      if (!isSilent) setIsSheetsModalOpen(true);
      return;
    }
    if (saveMode === 'oauth' && !sheetId) {
      if (!isSilent) setIsSheetsModalOpen(true);
      return;
    }

    if (!isSilent) setIsFetchingSheet(true);

    try {
      if (saveMode === 'webhook') {
        const res = await fetchLatestShiftFromWebhook(webhookUrl, shift);
        if (res.success && res.shift) {
          const sanitizedShift: ShiftInfo = {
            ...res.shift,
            eoOfficer: isRemovedPersonnel(res.shift.eoOfficer.name)
              ? { ...INITIAL_SHIFT_DATA.eoOfficer }
              : res.shift.eoOfficer,
            troubleshooters: (res.shift.troubleshooters || []).filter((ts) => !isRemovedPersonnel(ts.name))
          };
          if (sanitizedShift.troubleshooters.length === 0) {
            sanitizedShift.troubleshooters = [...INITIAL_SHIFT_DATA.troubleshooters];
          }
          setShift(sanitizedShift);
          const timeNow = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
          setLastSyncTime(timeNow);
          localStorage.setItem('pea_fang_last_sheet_sync', timeNow);

          if (!isSilent) {
            setSyncToast({
              message: `ดึงเวรล่าสุดแถวที่ ${res.rowNumber || ''} วัน${sanitizedShift.dayOfWeek} ที่ ${sanitizedShift.dayNumber} ${sanitizedShift.month} เรียบร้อย!`,
              type: 'success'
            });
            setTimeout(() => setSyncToast(null), 4000);
          }
        } else if (!isSilent) {
          setSyncToast({ message: res.message || 'ไม่พบข้อมูลแถวใน Google Sheet', type: 'error' });
          setTimeout(() => setSyncToast(null), 4000);
        }
      } else {
        const token = await getAccessToken();
        if (!token) {
          if (!isSilent) setIsSheetsModalOpen(true);
          return;
        }
        const res = await fetchLatestShiftFromOAuth(token, sheetId, shift);
        if (res.success && res.shift) {
          const sanitizedShift: ShiftInfo = {
            ...res.shift,
            eoOfficer: isRemovedPersonnel(res.shift.eoOfficer.name)
              ? { ...INITIAL_SHIFT_DATA.eoOfficer }
              : res.shift.eoOfficer,
            troubleshooters: (res.shift.troubleshooters || []).filter((ts) => !isRemovedPersonnel(ts.name))
          };
          if (sanitizedShift.troubleshooters.length === 0) {
            sanitizedShift.troubleshooters = [...INITIAL_SHIFT_DATA.troubleshooters];
          }
          setShift(sanitizedShift);
          const timeNow = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
          setLastSyncTime(timeNow);
          localStorage.setItem('pea_fang_last_sheet_sync', timeNow);

          if (!isSilent) {
            setSyncToast({
              message: `ดึงเวรล่าสุดแถวที่ ${res.rowNumber || ''} วัน${sanitizedShift.dayOfWeek} ที่ ${sanitizedShift.dayNumber} ${sanitizedShift.month} เรียบร้อย!`,
              type: 'success'
            });
            setTimeout(() => setSyncToast(null), 4000);
          }
        } else if (!isSilent) {
          setSyncToast({ message: res.message || 'ไม่พบข้อมูลแถวใน Google Sheet', type: 'error' });
          setTimeout(() => setSyncToast(null), 4000);
        }
      }
    } catch (error: any) {
      console.warn('Google Sheet auto-sync info:', error);
      if (!isSilent) {
        setSyncToast({
          message: error.message || 'ไม่สามารถดึงข้อมูลจาก Google Sheet ได้',
          type: 'error'
        });
        setTimeout(() => setSyncToast(null), 5000);
      }
    } finally {
      if (!isSilent) setIsFetchingSheet(false);
    }
  }, [shift]);

  // 0. Immediate purge of any removed personnel from localStorage and state on mount
  useEffect(() => {
    try {
      const savedDir = localStorage.getItem('pea_fang_personnel_directory');
      if (savedDir) {
        const parsed: PersonnelMember[] = JSON.parse(savedDir);
        const filtered = parsed.filter((m) => !isRemovedPersonnel(m.name));
        if (filtered.length !== parsed.length) {
          localStorage.setItem('pea_fang_personnel_directory', JSON.stringify(filtered));
          setPersonnelList(filtered);
        }
      }

      const savedShift = localStorage.getItem('pea_fang_shift_data');
      if (savedShift) {
        const parsed: ShiftInfo = JSON.parse(savedShift);
        let modified = false;
        if (isRemovedPersonnel(parsed.eoOfficer?.name)) {
          parsed.eoOfficer = { ...INITIAL_SHIFT_DATA.eoOfficer };
          modified = true;
        }
        if (parsed.troubleshooters && parsed.troubleshooters.some((ts) => isRemovedPersonnel(ts.name))) {
          parsed.troubleshooters = parsed.troubleshooters.filter((ts) => !isRemovedPersonnel(ts.name));
          if (parsed.troubleshooters.length === 0) {
            parsed.troubleshooters = [...INITIAL_SHIFT_DATA.troubleshooters];
          }
          modified = true;
        }
        if (modified) {
          localStorage.setItem('pea_fang_shift_data', JSON.stringify(parsed));
          setShift(parsed);
        }
      }
    } catch (e) {
      console.error('Error during initial personnel purge', e);
    }
  }, []);

  // 1. Auto-fetch on initial page load
  useEffect(() => {
    syncShiftFromGoogleSheet(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Manual Trigger
  const handleManualFetchLatestShift = () => {
    syncShiftFromGoogleSheet(false);
  };

  // Save to localStorage when state changes
  useEffect(() => {
    localStorage.setItem('pea_fang_shift_data', JSON.stringify(shift));
  }, [shift]);

  useEffect(() => {
    localStorage.setItem('pea_fang_personnel_directory', JSON.stringify(personnelList));
  }, [personnelList]);

  const handleQuickCopyLine = async () => {
    const text = formatLineMessage(shift);
    const success = await copyTextToClipboard(text);
    if (success) {
      setCopiedQuick(true);
      setTimeout(() => setCopiedQuick(false), 2500);
    }
  };

  const handleQuickExportExcel = () => {
    try {
      exportSingleShiftToExcel(shift);
      setSyncToast({
        type: 'success',
        message: `ดาวน์โหลดไฟล์ Excel (.xlsx) เวรประจำวัน${shift.dayOfWeek.replace(/^วัน/, '')} ที่ ${shift.dayNumber} ${shift.month} พ.ศ.${shift.yearBE} เรียบร้อยแล้ว!`
      });
      setTimeout(() => setSyncToast(null), 4000);
    } catch (e: any) {
      setSyncToast({
        type: 'error',
        message: e?.message || 'ไม่สามารถสร้างไฟล์ Excel ได้'
      });
      setTimeout(() => setSyncToast(null), 4000);
    }
  };

  const handleSaveShift = (updatedShift: ShiftInfo) => {
    setShift(updatedShift);
  };

  const handleUpdateOfficerStatus = (officerId: string, status: DutyOfficer['status']) => {
    if (officerId === shift.eoOfficer.id) {
      setShift((prev) => ({
        ...prev,
        eoOfficer: { ...prev.eoOfficer, status }
      }));
    } else {
      setShift((prev) => ({
        ...prev,
        troubleshooters: prev.troubleshooters.map((ts) =>
          ts.id === officerId ? { ...ts, status } : ts
        )
      }));
    }
  };

  // Direct assignment handlers from Directory
  const handleAssignEOFromDirectory = (member: PersonnelMember) => {
    setShift((prev) => ({
      ...prev,
      eoOfficer: {
        ...prev.eoOfficer,
        name: member.name,
        position: member.position,
        positionFull: member.positionFull,
        phone: member.phone,
        rawPhone: member.phone.replace(/[^0-9]/g, '')
      }
    }));
  };

  const handleAddTroubleshooterFromDirectory = (member: PersonnelMember) => {
    // Check if already in list
    const existing = shift.troubleshooters.find((ts) => ts.name.includes(member.name));
    if (existing) return;

    const newOfficer: DutyOfficer = {
      id: `ts-${Date.now()}`,
      name: member.name,
      position: member.position,
      positionFull: member.positionFull,
      roleCategory: 'troubleshooter',
      roleTitle: 'พนักงานแก้ไฟฟ้าขัดข้อง',
      phone: member.phone,
      rawPhone: member.phone.replace(/[^0-9]/g, ''),
      status: 'on_duty'
    };

    setShift((prev) => ({
      ...prev,
      troubleshooters: [...prev.troubleshooters, newOfficer]
    }));
  };

  const handleApplyPreset = (preset: ShiftPreset) => {
    // Find or fallback for EO
    const eoMember = personnelList.find((m) => m.name.includes(preset.eoOfficerName)) || {
      name: preset.eoOfficerName,
      position: 'พชง.',
      positionFull: 'พนักงานช่าง',
      phone: '082-9364817'
    };

    const tsOfficers: DutyOfficer[] = preset.troubleshootersNames.map((name, i) => {
      const found = personnelList.find((m) => m.name.includes(name));
      return {
        id: `ts-${Date.now()}-${i}`,
        name: found ? found.name : name,
        position: found ? found.position : 'ชชง.',
        positionFull: found ? found.positionFull : 'ช่างชำนาญการ',
        roleCategory: 'troubleshooter',
        roleTitle: 'พนักงานแก้ไฟฟ้าขัดข้อง',
        phone: found ? found.phone : '080-0000000',
        rawPhone: (found ? found.phone : '0800000000').replace(/[^0-9]/g, ''),
        status: 'on_duty'
      };
    });

    setShift((prev) => ({
      ...prev,
      timeRange: preset.timeRange,
      shiftName: preset.title,
      eoOfficer: {
        ...prev.eoOfficer,
        name: eoMember.name,
        position: eoMember.position,
        positionFull: eoMember.positionFull,
        phone: eoMember.phone,
        rawPhone: eoMember.phone.replace(/[^0-9]/g, '')
      },
      troubleshooters: tsOfficers
    }));
  };

  // Filter troubleshooters based on search
  const filteredTroubleshooters = shift.troubleshooters.filter((ts) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      ts.name.toLowerCase().includes(q) ||
      ts.phone.includes(q) ||
      ts.position.toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-['Prompt',sans-serif]">
      {/* Official Header */}
      <Header
        shift={shift}
        onOpenLineModal={() => setIsLineModalOpen(true)}
        onOpenPrintModal={() => setIsPrintModalOpen(true)}
        onOpenEditModal={() => setIsEditModalOpen(true)}
        lastSyncTime={lastSyncTime}
        onQuickSync={handleManualFetchLatestShift}
        isSyncing={isFetchingSheet}
      />

      {/* Quick Action Navigation Strip */}
      <QuickActionStrip
        onOpenLineModal={() => setIsLineModalOpen(true)}
        onOpenPrintModal={() => setIsPrintModalOpen(true)}
        onOpenEditModal={() => setIsEditModalOpen(true)}
        onOpenDirectoryModal={() => setIsDirectoryModalOpen(true)}
        onOpenSafetyModal={() => setIsSafetyModalOpen(true)}
        onOpenSheetsModal={() => setIsSheetsModalOpen(true)}
        onQuickCopyLine={handleQuickCopyLine}
        onQuickFetchSheet={handleManualFetchLatestShift}
        onExportExcel={handleQuickExportExcel}
        isFetchingSheet={isFetchingSheet}
        copied={copiedQuick}
      />

      {/* Sync Toast Notification */}
      {syncToast && (
        <div className="fixed top-20 right-4 z-50">
          <div
            className={`px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-xs sm:text-sm font-medium border ${
              syncToast.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 shadow-emerald-900/10'
                : 'bg-rose-50 border-rose-300 text-rose-900 shadow-rose-900/10'
            }`}
          >
            {syncToast.type === 'success' ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{syncToast.message}</span>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
        {/* Section 1: E/O Dispatcher (Featured VIP Officer) */}
        <section aria-labelledby="eo-section-heading">
          <EOCard
            officer={shift.eoOfficer}
            stationName={shift.stationName}
            onStatusChange={(status) => handleUpdateOfficerStatus(shift.eoOfficer.id, status)}
          />
        </section>

        {/* Section 2: Troubleshooter Linemen Team */}
        <section aria-labelledby="troubleshooter-section-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-purple-100 text-purple-700 border border-purple-200">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <h2 id="troubleshooter-section-heading" className="text-xl sm:text-2xl font-bold text-slate-900">
                  พนักงานแก้ไฟฟ้าขัดข้อง (Linemen)
                </h2>
                <p className="text-xs text-slate-500">
                  ทีมช่างสนามประจำเวร กฟส.ฝาง จำนวน {shift.troubleshooters.length} นาย (ปฏิบัติงานรถคันเดียวกัน)
                </p>
              </div>
            </div>

            {/* Quick Actions for Roster */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                onClick={() => setIsDirectoryModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-purple-50 text-purple-700 border border-purple-200 text-xs font-semibold transition cursor-pointer shadow-sm"
                title="เลือกช่างจากทำเนียบรายชื่อ"
              >
                <UserCheck className="w-3.5 h-3.5 text-purple-600" />
                <span>เลือกรายชื่อ</span>
              </button>

              {/* Quick Search */}
              <div className="relative flex-1 sm:w-60">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อ, เบอร์โทร..."
                  className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-100 placeholder:text-slate-400 shadow-sm"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-2 text-xs text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Troubleshooter Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {filteredTroubleshooters.map((officer, index) => (
              <TroubleshooterCard
                key={officer.id || index}
                officer={officer}
                index={index}
                stationName={shift.stationName}
                onStatusChange={(id, status) => handleUpdateOfficerStatus(id, status)}
              />
            ))}
          </div>

          {filteredTroubleshooters.length === 0 && (
            <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-500 shadow-sm">
              <p className="text-sm">ไม่พบรายชื่อช่างที่ตรงกับคำค้นหา "{searchQuery}"</p>
              <button
                onClick={() => setSearchQuery('')}
                className="mt-2 text-xs text-purple-700 hover:text-purple-600 underline cursor-pointer"
              >
                ล้างคำค้นหา
              </button>
            </div>
          )}
        </section>

        {/* Section 3: Fang Substation Info & Coverage Areas */}
        <section aria-labelledby="fang-info-heading">
          <FangSubstationInfo shift={shift} />
        </section>
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-200 bg-white py-5 px-4 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-slate-700 font-medium">
            <Zap className="w-4 h-4 text-amber-500 fill-amber-400" />
            <span>การไฟฟ้าส่วนภูมิภาค สาขาฝาง (กฟส.ฝาง) | PEA Fang Emergency Dispatch</span>
          </div>

          <div className="flex items-center gap-3">
            <span>เบอร์ติดต่อ: <strong className="text-slate-700">{shift.mainPhone}</strong></span>
            <span>•</span>
            <span className="text-purple-700 font-semibold">สายด่วน PEA 1129</span>
          </div>
        </div>
      </footer>

      {/* Modals */}
      <LineShareModal
        shift={shift}
        isOpen={isLineModalOpen}
        onClose={() => setIsLineModalOpen(false)}
      />

      <ShiftPosterModal
        shift={shift}
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
      />

      <EditShiftModal
        shift={shift}
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        onSave={handleSaveShift}
        personnelList={personnelList}
        onOpenSheetsModal={() => setIsSheetsModalOpen(true)}
        onNotifySync={(message, type) => {
          setSyncToast({ message, type });
          setTimeout(() => setSyncToast(null), 4500);
        }}
      />

      <GoogleSheetsModal
        shift={shift}
        isOpen={isSheetsModalOpen}
        onClose={() => setIsSheetsModalOpen(false)}
        onApplyShiftFromSheet={(fetchedShift) => setShift(fetchedShift)}
      />

      <PersonnelDirectoryModal
        isOpen={isDirectoryModalOpen}
        onClose={() => setIsDirectoryModalOpen(false)}
        shift={shift}
        onApplyPreset={handleApplyPreset}
        onAssignEO={handleAssignEOFromDirectory}
        onAddTroubleshooter={handleAddTroubleshooterFromDirectory}
        personnelList={personnelList}
        onUpdatePersonnelList={setPersonnelList}
      />

      <SafetyGuideModal
        isOpen={isSafetyModalOpen}
        onClose={() => setIsSafetyModalOpen(false)}
        stationPhone={shift.mainPhone}
      />
    </div>
  );
}
