import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  User,
  Calendar,
  Clock,
  Layers,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Check,
  Search,
  Pencil,
  ClipboardPaste,
  Truck,
  Sparkles,
  FileSpreadsheet,
  Wrench,
  AlertCircle
} from 'lucide-react';
import { ShiftInfo, DutyOfficer, PersonnelMember } from '../types';
import { INITIAL_SHIFT_DATA, DEFAULT_SHIFT_PRESETS } from '../data/initialData';
import { getAccessToken } from '../services/googleAuth';
import {
  appendShiftToSheet,
  appendShiftViaWebhook,
  getBangkokTimestamp,
  isVehicleString
} from '../services/googleSheetsService';
import {
  getBangkokCurrentDate,
  calculateThaiDayOfWeek,
  THAI_DAYS,
  THAI_MONTHS,
  parseLineMessageToShift
} from '../utils/helpers';
import { getActiveWebhookUrl, getActiveSheetId, getActiveSaveMode } from '../config/sheetsConfig';

interface EditShiftModalProps {
  shift: ShiftInfo;
  isOpen: boolean;
  onClose: () => void;
  onSave: (updatedShift: ShiftInfo) => void;
  personnelList: PersonnelMember[];
  onOpenSheetsModal?: () => void;
  onNotifySync?: (message: string, type: 'success' | 'error') => void;
}

const THAI_YEARS = [2567, 2568, 2569, 2570, 2571, 2572, 2573, 2574, 2575];

const SHIFT_OPTIONS = [
  {
    id: 'shift-1',
    label: 'กะ 1',
    shortTime: '00.30 - 08.30',
    timeRange: '00.30 - 08.30 น.',
    shiftName: 'กะ 1 (00.30 - 08.30 น.)',
    desc: 'ดึก - เช้า'
  },
  {
    id: 'shift-2',
    label: 'กะ 2',
    shortTime: '08.30 - 16.30',
    timeRange: '08.30 - 16.30 น.',
    shiftName: 'กะ 2 (08.30 - 16.30 น.)',
    desc: 'กลางวัน'
  },
  {
    id: 'shift-3',
    label: 'กะ 3',
    shortTime: '16.30 - 00.30',
    timeRange: '16.30 - 00.30 น.',
    shiftName: 'กะ 3 (16.30 - 00.30 น.)',
    desc: 'เย็น - ค่ำ'
  }
];

const DEFAULT_SHARED_VEHICLE = 'รถแก้กระแสไฟฟ้าขัดข้อง';

const getValidSharedVehicle = (list: DutyOfficer[]): string => {
  for (const item of list) {
    const v = item.vehiclePlate?.trim() || '';
    if (v && isVehicleString(v) && !v.includes('คันที่')) {
      return v;
    }
  }
  return DEFAULT_SHARED_VEHICLE;
};

const ensureTroubleshooterSlots = (list: DutyOfficer[], sharedVeh?: string): DutyOfficer[] => {
  const candidate = sharedVeh?.trim() || '';
  const teamVehicle =
    candidate && isVehicleString(candidate) && !candidate.includes('คันที่')
      ? candidate
      : getValidSharedVehicle(list);

  const result = list.map((item) => ({
    ...item,
    vehiclePlate: teamVehicle
  }));
  return result.length > 0 ? result : [{
    id: `ts-empty-1`,
    name: '',
    position: 'พชง.',
    positionFull: 'พนักงานช่าง',
    roleCategory: 'troubleshooter',
    roleTitle: 'พนักงานแก้ไฟฟ้าขัดข้อง',
    vehiclePlate: teamVehicle,
    phone: '',
    rawPhone: '',
    status: 'on_duty'
  }];
};

const isEoMember = (m: PersonnelMember) =>
  m.defaultRole === 'eo' ||
  m.name.includes('กอบชัย') ||
  m.name.includes('กฤตพัส') ||
  m.name.includes('วัฒนพงศ์') ||
  m.name.includes('ณัฐพงค์');

export const EditShiftModal: React.FC<EditShiftModalProps> = ({
  shift,
  isOpen,
  onClose,
  onSave,
  personnelList,
  onOpenSheetsModal,
  onNotifySync
}) => {
  const [sharedVehicle, setSharedVehicle] = useState<string>(() =>
    getValidSharedVehicle(shift.troubleshooters || [])
  );
  const [formData, setFormData] = useState<ShiftInfo>(() => {
    const veh = getValidSharedVehicle(shift.troubleshooters || []);
    return {
      ...JSON.parse(JSON.stringify(shift)),
      troubleshooters: ensureTroubleshooterSlots(shift.troubleshooters || [], veh)
    };
  });

  // UI state for effortless entry
  const [activeSlotIndex, setActiveSlotIndex] = useState<number>(0);
  const [editingSlotIndex, setEditingSlotIndex] = useState<number | null>(null);
  const [isEditingEoManual, setIsEditingEoManual] = useState(false);
  const [showManualDate, setShowManualDate] = useState(false);
  const [showExtraInfo, setShowExtraInfo] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [techSearch, setTechSearch] = useState('');
  const [techFilter, setTechFilter] = useState<'all' | 'พชง.' | 'ชชง.'>('all');
  const [syncToSheet, setSyncToSheet] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const saveMode = getActiveSaveMode();
  const webhookUrl = getActiveWebhookUrl();
  const sheetId = getActiveSheetId();
  const isSheetConfigured = Boolean(
    (webhookUrl && (saveMode === 'webhook' || !sheetId)) ||
    (saveMode === 'oauth' && sheetId)
  );

  useEffect(() => {
    if (isOpen) {
      const cloned: ShiftInfo = JSON.parse(JSON.stringify(shift));
      const veh = getValidSharedVehicle(cloned.troubleshooters || []);
      setSharedVehicle(veh);
      cloned.troubleshooters = ensureTroubleshooterSlots(cloned.troubleshooters || [], veh);
      setFormData(cloned);

      // Focus first empty slot if any, else slot 0
      const firstEmpty = cloned.troubleshooters.findIndex((t) => !t.name.trim());
      setActiveSlotIndex(firstEmpty >= 0 ? firstEmpty : 0);
      setEditingSlotIndex(null);
      setIsEditingEoManual(false);
      setShowManualDate(false);
      setShowExtraInfo(false);
      setShowPasteBox(false);
      setPasteText('');
      setPasteFeedback(null);
      setTechSearch('');
      setTechFilter('all');
      setFormError(null);
    }
  }, [shift, isOpen]);

  const eoOptions = useMemo(() => {
    const filtered = personnelList.filter(isEoMember);
    return filtered.length > 0 ? filtered : personnelList.slice(0, 4);
  }, [personnelList]);

  const technicianOptions = useMemo(() => {
    const q = techSearch.toLowerCase().trim();
    return personnelList.filter((m) => {
      if (isEoMember(m)) return false;
      if (techFilter === 'พชง.' && !m.position.includes('พชง')) return false;
      if (techFilter === 'ชชง.' && !m.position.includes('ชชง')) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.phone.includes(q) ||
        m.position.toLowerCase().includes(q)
      );
    });
  }, [personnelList, techSearch, techFilter]);

  if (!isOpen) return null;

  const filledCount = formData.troubleshooters.filter((t) => t.name.trim().length > 0).length;
  const totalSlots = formData.troubleshooters.length;
  const currentTeamVehicle =
    sharedVehicle.trim() && isVehicleString(sharedVehicle.trim())
      ? sharedVehicle.trim()
      : DEFAULT_SHARED_VEHICLE;

  const handleApplyDateObject = (d: Date) => {
    const bangkokInfo = getBangkokCurrentDate(d);
    setFormData((prev) => ({
      ...prev,
      dayOfWeek: bangkokInfo.dayOfWeek,
      dayNumber: bangkokInfo.dayNumber,
      month: bangkokInfo.month,
      yearBE: bangkokInfo.yearBE
    }));
  };

  const handleSetToday = () => handleApplyDateObject(new Date());

  const handleSetTomorrow = () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    handleApplyDateObject(tomorrow);
  };

  const handleCalendarPick = (isoString: string) => {
    if (!isoString) return;
    const parts = isoString.split('-');
    if (parts.length === 3) {
      handleApplyDateObject(
        new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10))
      );
    }
  };

  const handleSelectEO = (member: PersonnelMember) => {
    setFormData((prev) => ({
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
    setIsEditingEoManual(false);
    setFormError(null);
  };

  const handleEOChange = (field: keyof DutyOfficer, value: string) => {
    setFormData((prev) => ({
      ...prev,
      eoOfficer: {
        ...prev.eoOfficer,
        [field]: value,
        rawPhone: field === 'phone' ? value.replace(/[^0-9]/g, '') : prev.eoOfficer.rawPhone
      }
    }));
  };

  const handleTSChange = (index: number, field: keyof DutyOfficer, value: string) => {
    setFormData((prev) => {
      const updated = [...prev.troubleshooters];
      updated[index] = {
        ...updated[index],
        [field]: value,
        rawPhone: field === 'phone' ? value.replace(/[^0-9]/g, '') : updated[index].rawPhone
      };
      return { ...prev, troubleshooters: updated };
    });
  };

  const findAssignedSlotIndex = (memberName: string) =>
    formData.troubleshooters.findIndex(
      (t) => t.name.trim() && (t.name.trim() === memberName.trim() || t.name.includes(memberName.trim()))
    );

  const handlePickTechnician = (member: PersonnelMember) => {
    const existingIdx = findAssignedSlotIndex(member.name);

    // If clicking someone already assigned, clear them from that slot and focus it
    if (existingIdx >= 0) {
      setFormData((prev) => {
        const updated = [...prev.troubleshooters];
        updated[existingIdx] = {
          ...updated[existingIdx],
          name: '',
          phone: '',
          rawPhone: '',
          position: 'พชง.',
          positionFull: 'พนักงานช่าง'
        };
        return { ...prev, troubleshooters: updated };
      });
      setActiveSlotIndex(existingIdx);
      return;
    }

    setFormData((prev) => {
      const updated = [...prev.troubleshooters];
      const targetIdx = Math.min(Math.max(activeSlotIndex, 0), updated.length - 1);
      updated[targetIdx] = {
        ...updated[targetIdx],
        id: updated[targetIdx].id || `ts-${Date.now()}-${targetIdx}`,
        name: member.name,
        position: member.position,
        positionFull: member.positionFull,
        roleCategory: 'troubleshooter',
        roleTitle: 'พนักงานแก้ไฟฟ้าขัดข้อง',
        vehiclePlate: currentTeamVehicle,
        phone: member.phone,
        rawPhone: member.phone.replace(/[^0-9]/g, ''),
        status: updated[targetIdx].status || 'on_duty'
      };

      // Auto-advance to next empty slot
      const nextEmptyAfter = updated.findIndex((t, i) => i > targetIdx && !t.name.trim());
      const anyEmpty = updated.findIndex((t) => !t.name.trim());
      if (nextEmptyAfter >= 0) {
        setActiveSlotIndex(nextEmptyAfter);
      } else if (anyEmpty >= 0) {
        setActiveSlotIndex(anyEmpty);
      } else if (targetIdx < updated.length - 1) {
        setActiveSlotIndex(targetIdx + 1);
      }

      return { ...prev, troubleshooters: updated };
    });

    setFormError(null);
  };

  const handleAddSlot = () => {
    setFormData((prev) => {
      const nextIdx = prev.troubleshooters.length;
      const newSlot: DutyOfficer = {
        id: `ts-${Date.now()}`,
        name: '',
        position: 'ชชง.',
        positionFull: 'ช่างชำนาญการ',
        roleCategory: 'troubleshooter',
        roleTitle: 'พนักงานแก้ไฟฟ้าขัดข้อง',
        vehiclePlate: currentTeamVehicle,
        phone: '',
        rawPhone: '',
        status: 'on_duty'
      };
      setActiveSlotIndex(nextIdx);
      return { ...prev, troubleshooters: [...prev.troubleshooters, newSlot] };
    });
  };

  const handleClearOrRemoveSlot = (index: number) => {
    setFormData((prev) => {
      // Keep minimum 3 slots nicely, or remove if > 3
      if (prev.troubleshooters.length > 3) {
        const updated = prev.troubleshooters.filter((_, i) => i !== index);
        setActiveSlotIndex(Math.max(0, Math.min(activeSlotIndex, updated.length - 1)));
        if (editingSlotIndex === index) setEditingSlotIndex(null);
        return { ...prev, troubleshooters: updated };
      }
      const updated = [...prev.troubleshooters];
      updated[index] = {
        ...updated[index],
        name: '',
        phone: '',
        rawPhone: ''
      };
      setActiveSlotIndex(index);
      return { ...prev, troubleshooters: updated };
    });
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = DEFAULT_SHIFT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;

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
        vehiclePlate: currentTeamVehicle,
        phone: found ? found.phone : '080-0000000',
        rawPhone: (found ? found.phone : '0800000000').replace(/[^0-9]/g, ''),
        status: 'on_duty'
      };
    });

    setFormData((prev) => ({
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
    setFormError(null);
  };

  const handleParseLineText = () => {
    if (!pasteText.trim()) {
      setPasteFeedback({ type: 'error', text: 'กรุณาวางข้อความตารางเวรจาก LINE ก่อนกดดึงข้อมูล' });
      return;
    }

    const parsed = parseLineMessageToShift(pasteText, personnelList);
    if (parsed.matchedFields.length === 0) {
      setPasteFeedback({
        type: 'error',
        text: 'ไม่พบข้อมูลที่ตรงรูปแบบ กรุณาตรวจสอบข้อความที่วางอีกครั้ง'
      });
      return;
    }

    setFormData((prev) => ({
      ...prev,
      dayOfWeek: parsed.dayOfWeek || prev.dayOfWeek,
      dayNumber: parsed.dayNumber || prev.dayNumber,
      month: parsed.month || prev.month,
      yearBE: parsed.yearBE || prev.yearBE,
      timeRange: parsed.timeRange || prev.timeRange,
      shiftName: parsed.shiftName || prev.shiftName,
      mainPhone: parsed.mainPhone || prev.mainPhone,
      eoOfficer: parsed.eoOfficer ? { ...prev.eoOfficer, ...parsed.eoOfficer } : prev.eoOfficer,
      troubleshooters:
        parsed.troubleshooters && parsed.troubleshooters.length > 0
          ? ensureTroubleshooterSlots(parsed.troubleshooters, currentTeamVehicle)
          : prev.troubleshooters
    }));

    setPasteFeedback({
      type: 'success',
      text: `ดึงข้อมูลสำเร็จ: ${parsed.matchedFields.join(', ')}`
    });
    setFormError(null);
  };

  const handleClearTeam = () => {
    setFormData((prev) => ({
      ...prev,
      troubleshooters: prev.troubleshooters.slice(0, 3).map((t) => ({
        ...t,
        name: '',
        phone: '',
        rawPhone: '',
        vehiclePlate: currentTeamVehicle
      }))
    }));
    setActiveSlotIndex(0);
    setEditingSlotIndex(null);
  };

  const handleResetToDefault = () => {
    const def: ShiftInfo = JSON.parse(JSON.stringify(INITIAL_SHIFT_DATA));
    const veh = getValidSharedVehicle(def.troubleshooters);
    setSharedVehicle(veh);
    def.troubleshooters = ensureTroubleshooterSlots(def.troubleshooters, veh);
    setFormData(def);
    setActiveSlotIndex(0);
    setEditingSlotIndex(null);
    setFormError(null);
  };

  const isDateToday = (() => {
    const today = getBangkokCurrentDate();
    return (
      formData.dayNumber === today.dayNumber &&
      formData.month === today.month &&
      formData.yearBE === today.yearBE
    );
  })();

  const isDateTomorrow = (() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const t = getBangkokCurrentDate(tomorrow);
    return (
      formData.dayNumber === t.dayNumber &&
      formData.month === t.month &&
      formData.yearBE === t.yearBE
    );
  })();

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const validTroubleshooters = formData.troubleshooters
      .filter((t) => t.name.trim().length > 0)
      .map((t) => ({
        ...t,
        name: t.name.trim(),
        position: t.position.trim() || 'ชชง.',
        phone: t.phone.trim(),
        rawPhone: t.phone.replace(/[^0-9]/g, ''),
        vehiclePlate: currentTeamVehicle
      }));

    if (!formData.eoOfficer.name.trim()) {
      setFormError('กรุณาเลือกผู้สั่งการ E/O');
      return;
    }

    if (validTroubleshooters.length === 0) {
      setFormError('กรุณาเลือกพนักงานแก้ไฟฟ้าขัดข้องอย่างน้อย 1 คน');
      return;
    }

    setFormError(null);
    const updatedShift: ShiftInfo = {
      ...formData,
      eoOfficer: {
        ...formData.eoOfficer,
        name: formData.eoOfficer.name.trim(),
        position: formData.eoOfficer.position.trim() || 'พชง.',
        phone: formData.eoOfficer.phone.trim(),
        rawPhone: formData.eoOfficer.phone.replace(/[^0-9]/g, '')
      },
      troubleshooters: validTroubleshooters,
      updatedAt: getBangkokTimestamp()
    };

    onSave(updatedShift);

    if (syncToSheet && isSheetConfigured) {
      setIsSyncing(true);
      try {
        if (webhookUrl && (saveMode === 'webhook' || !sheetId)) {
          await appendShiftViaWebhook(webhookUrl, updatedShift);
          onNotifySync?.('บันทึกข้อมูลเวรและส่งลง Google Sheet เรียบร้อย!', 'success');
        } else if (saveMode === 'oauth' && sheetId) {
          const token = await getAccessToken();
          if (token) {
            await appendShiftToSheet(token, sheetId, updatedShift);
            onNotifySync?.('บันทึกข้อมูลเวรและส่งลง Google Sheet เรียบร้อย!', 'success');
          } else {
            onNotifySync?.('บันทึกบนหน้าเว็บแล้ว (กรุณาเข้าสู่ระบบ Google เพื่อส่งเข้า Sheet)', 'error');
          }
        }
      } catch (err) {
        console.warn('Google Sheet sync error:', err);
        onNotifySync?.('บันทึกบนหน้าเว็บแล้ว แต่ส่งเข้า Google Sheet ขัดข้อง', 'error');
      } finally {
        setIsSyncing(false);
      }
    } else {
      onNotifySync?.('บันทึกข้อมูลเวรบนหน้าเว็บเรียบร้อยแล้ว', 'success');
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-white/40 backdrop-blur-sm animate-in fade-in">
      <div className="relative w-full max-w-3xl bg-white border border-slate-300 rounded-2xl shadow-xl text-slate-900 max-h-[94vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-purple-100 border border-purple-300">
              <Sparkles className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                ลงข้อมูลเวรแบบด่วน
              </h2>
              <p className="text-xs text-slate-500">
                กดเลือกตาม 3 ขั้นตอน จบในไม่กี่วินาที
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-4 sm:px-6 py-4 space-y-4 flex-1">
          {/* Smart LINE Paste (Collapsible Shortcut) */}
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-emerald-50 transition cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-emerald-800">
                <ClipboardPaste className="w-4 h-4 text-emerald-600" />
                <span>วางข้อความจาก LINE เพื่อกรอกอัตโนมัติ (ประหยัดเวลาสุดๆ)</span>
              </div>
              {showPasteBox ? (
                <ChevronUp className="w-4 h-4 text-emerald-600" />
              ) : (
                <ChevronDown className="w-4 h-4 text-emerald-600" />
              )}
            </button>

            {showPasteBox && (
              <div className="px-3.5 pb-3.5 space-y-2 border-t border-emerald-500/20 pt-2.5">
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={4}
                  placeholder={'วางข้อความตารางเวรจาก LINE เช่น:\n📅 ประจำวัน ศุกร์ ที่ 25 เดือน ธันวาคม พ.ศ.2569\n⏰ เวลา 16.30 - 00.30 น.\n1. นาย... 08x-xxxxxxx'}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none placeholder:text-slate-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleParseLineText}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>ดึงข้อมูลลงฟอร์ม</span>
                  </button>
                  {pasteFeedback && (
                    <span
                      className={`text-xs font-medium ${
                        pasteFeedback.type === 'success' ? 'text-emerald-800' : 'text-rose-800'
                      }`}
                    >
                      {pasteFeedback.text}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Step 1: Date & Shift (1-Tap) */}
          <section className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-xs font-bold flex items-center justify-center">
                  1
                </span>
                <h3 className="text-sm font-bold text-slate-900">เลือกวันและกะเวร</h3>
              </div>

              <div className="text-xs sm:text-sm font-semibold text-amber-800 bg-amber-50 border border-amber-300 px-2.5 py-1 rounded-lg">
                วัน{formData.dayOfWeek.replace(/^วัน/, '')} ที่ {formData.dayNumber} {formData.month} {formData.yearBE}
              </div>
            </div>

            {/* Quick Date Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSetToday}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition cursor-pointer ${
                  isDateToday
                    ? 'bg-purple-600 border-purple-400 text-white shadow'
                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                }`}
              >
                วันนี้
              </button>
              <button
                type="button"
                onClick={handleSetTomorrow}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition cursor-pointer ${
                  isDateTomorrow
                    ? 'bg-purple-600 border-purple-400 text-white shadow'
                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                }`}
              >
                พรุ่งนี้
              </button>
              <label className="px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition cursor-pointer inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-600" />
                <span>เลือกจากปฏิทิน</span>
                <input
                  type="date"
                  onChange={(e) => handleCalendarPick(e.target.value)}
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                onClick={() => setShowManualDate((v) => !v)}
                className="ml-auto text-xs text-slate-500 hover:text-slate-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{showManualDate ? 'ซ่อนปรับเอง' : 'ปรับวัน/เวลาเอง'}</span>
                {showManualDate ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* 3 Big Shift Buttons */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              {SHIFT_OPTIONS.map((opt) => {
                const normalizeTimeRange = (s: string) =>
                  s.replace(/:/g, '.').replace(/\s+/g, '').replace(/น\.?/g, '');
                const isActive = normalizeTimeRange(formData.timeRange).includes(
                  normalizeTimeRange(opt.shortTime)
                );
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        timeRange: opt.timeRange,
                        shiftName: opt.shiftName
                      }))
                    }
                    className={`px-2.5 py-2.5 rounded-xl border text-center transition cursor-pointer ${
                      isActive
                        ? 'bg-amber-50 border-amber-400 text-amber-800 shadow-sm'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1 font-bold text-sm">
                      <Clock className={`w-3.5 h-3.5 ${isActive ? 'text-amber-800' : 'text-slate-500'}`} />
                      <span>{opt.label}</span>
                    </div>
                    <div className="text-[11px] font-mono opacity-90 mt-0.5">{opt.shortTime}</div>
                    <div className="text-[10px] text-slate-500">{opt.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Collapsible Manual Date & Preset Loader */}
            {showManualDate && (
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <select
                    value={formData.dayOfWeek}
                    onChange={(e) => setFormData({ ...formData, dayOfWeek: e.target.value })}
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 focus:border-purple-500 focus:outline-none"
                  >
                    {THAI_DAYS.map((d) => (
                      <option key={d} value={d}>วัน{d}</option>
                    ))}
                  </select>
                  <select
                    value={formData.dayNumber}
                    onChange={(e) => {
                      const newDay = parseInt(e.target.value, 10) || 1;
                      setFormData({
                        ...formData,
                        dayNumber: newDay,
                        dayOfWeek: calculateThaiDayOfWeek(newDay, formData.month, formData.yearBE)
                      });
                    }}
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 focus:border-purple-500 focus:outline-none font-mono"
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>วันที่ {n}</option>
                    ))}
                  </select>
                  <select
                    value={formData.month}
                    onChange={(e) => {
                      const newMonth = e.target.value;
                      setFormData({
                        ...formData,
                        month: newMonth,
                        dayOfWeek: calculateThaiDayOfWeek(formData.dayNumber, newMonth, formData.yearBE)
                      });
                    }}
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 focus:border-purple-500 focus:outline-none"
                  >
                    {THAI_MONTHS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  <select
                    value={formData.yearBE}
                    onChange={(e) => {
                      const newYear = parseInt(e.target.value, 10) || 2569;
                      setFormData({
                        ...formData,
                        yearBE: newYear,
                        dayOfWeek: calculateThaiDayOfWeek(formData.dayNumber, formData.month, newYear)
                      });
                    }}
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 focus:border-purple-500 focus:outline-none font-mono"
                  >
                    {THAI_YEARS.map((y) => (
                      <option key={y} value={y}>พ.ศ. {y}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                  <div className="flex-1">
                    <input
                      type="text"
                      value={formData.timeRange}
                      onChange={(e) => setFormData({ ...formData, timeRange: e.target.value })}
                      placeholder="กำหนดเวลาเอง เช่น 16.30 - 00.30 น."
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 font-mono focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                      <Layers className="w-3 h-3 text-purple-600" />
                      ชุดเวรสำเร็จรูป:
                    </span>
                    {DEFAULT_SHIFT_PRESETS.map((p, idx) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleApplyPreset(p.id)}
                        className="px-2.5 py-1 rounded-md text-[11px] bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 transition cursor-pointer"
                      >
                        ชุดกะ {idx + 1}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Step 2: E/O Officer (Direct 4 Tappable Cards) */}
          <section className="bg-purple-50 p-4 rounded-xl border border-purple-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-purple-50 text-purple-800 border border-purple-400/50 text-xs font-bold flex items-center justify-center">
                  2
                </span>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-purple-800" />
                  เลือกผู้สั่งการ E/O (แตะชื่อได้เลย)
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setIsEditingEoManual((v) => !v)}
                className="text-xs text-purple-800 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                <span>{isEditingEoManual ? 'ปิดแก้ไขเอง' : 'กรอกเอง'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {eoOptions.map((member) => {
                const isSelected =
                  formData.eoOfficer.name.trim() === member.name.trim() ||
                  formData.eoOfficer.name.includes(member.name.replace(/^(นาย|ว่าที่\s*ร\.ต\.)\s*/, '').trim());
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => handleSelectEO(member)}
                    className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                      isSelected
                        ? 'bg-purple-50 border-purple-400 text-slate-900 shadow-md shadow-slate-900/10'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-purple-300 hover:bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{member.name}</div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5">
                        {member.position} • {member.phone}
                      </div>
                    </div>
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? 'bg-purple-500 border-purple-300 text-white'
                          : 'border-slate-300 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </div>
                  </button>
                );
              })}
            </div>

            {isEditingEoManual && (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-purple-200 text-sm">
                <input
                  type="text"
                  value={formData.eoOfficer.name}
                  onChange={(e) => handleEOChange('name', e.target.value)}
                  placeholder="ชื่อ-สกุล E/O"
                  className="sm:col-span-6 bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-slate-900 focus:border-purple-500 focus:outline-none text-xs sm:text-sm"
                />
                <input
                  type="text"
                  value={formData.eoOfficer.position}
                  onChange={(e) => handleEOChange('position', e.target.value)}
                  placeholder="ตำแหน่ง"
                  className="sm:col-span-2 bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-slate-900 text-center focus:border-purple-500 focus:outline-none text-xs sm:text-sm"
                />
                <input
                  type="text"
                  value={formData.eoOfficer.phone}
                  onChange={(e) => handleEOChange('phone', e.target.value)}
                  placeholder="เบอร์โทร"
                  className="sm:col-span-4 bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-amber-800 font-mono focus:border-purple-500 focus:outline-none text-xs sm:text-sm"
                />
              </div>
            )}
          </section>

          {/* Step 3: Troubleshooter Slots + Fast One-Tap Picker */}
          <section className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-bold flex items-center justify-center">
                  3
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Wrench className="w-4 h-4 text-amber-600" />
                    เลือกช่างแก้ไฟฟ้าขัดข้อง ({filledCount}/{totalSlots})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    แตะรายชื่อด้านล่างได้เลย ระบบจะเติมลง <span className="text-amber-800 font-semibold">คนที่ {activeSlotIndex + 1}</span> และเลื่อนช่องถัดไปให้อัตโนมัติ (ไปรถคันเดียวกัน)
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowExtraInfo(true)}
                  className="px-2.5 py-1 text-[11px] rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 inline-flex items-center gap-1 transition cursor-pointer"
                  title="กดเพื่อแก้ไขชื่อรถหรือทะเบียนรถที่ใช้ร่วมกัน"
                >
                  <Truck className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[160px]">{currentTeamVehicle}</span>
                </button>
                {filledCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearTeam}
                    className="px-2.5 py-1 text-xs rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                  >
                    ล้างทีม
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddSlot}
                  className="px-2.5 py-1 text-xs rounded-lg bg-slate-100 hover:bg-slate-200 text-emerald-800 border border-slate-300 inline-flex items-center gap-1 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>เพิ่มคน</span>
                </button>
              </div>
            </div>

            {/* Selected Team Slots */}
            <div className="space-y-2">
              {formData.troubleshooters.map((ts, index) => {
                const isActive = activeSlotIndex === index;
                const isEditing = editingSlotIndex === index;
                const isEmpty = !ts.name.trim();

                return (
                  <div
                    key={ts.id || index}
                    onClick={() => setActiveSlotIndex(index)}
                    className={`rounded-xl border transition cursor-pointer overflow-hidden ${
                      isActive
                        ? 'bg-purple-50 border-amber-400/80 ring-1 ring-amber-400/40'
                        : isEmpty
                        ? 'bg-white border-dashed border-slate-300 hover:border-slate-400'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs font-bold shrink-0 ${
                            isActive
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          คนที่ {index + 1}
                        </span>

                        {isEmpty ? (
                          <span className="text-xs sm:text-sm text-slate-500 italic">
                            {isActive ? 'กำลังเลือก... แตะรายชื่อด้านล่าง' : 'ว่าง (แตะเพื่อเลือกช่องนี้)'}
                          </span>
                        ) : (
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {ts.name}
                              <span className="ml-1.5 text-xs font-normal text-purple-800">
                                ({ts.position})
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                              <span className="font-mono text-amber-800">{ts.phone || 'ไม่มีเบอร์'}</span>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSlotIndex(index);
                            setEditingSlotIndex(isEditing ? null : index);
                          }}
                          className={`p-1.5 rounded-lg transition cursor-pointer ${
                            isEditing
                              ? 'bg-purple-600 text-white'
                              : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                          }`}
                          title="แก้ไขชื่อ / เบอร์เอง"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {(!isEmpty || formData.troubleshooters.length > 3) && (
                          <button
                            type="button"
                            onClick={() => handleClearOrRemoveSlot(index)}
                            className="p-1.5 rounded-lg text-rose-600 hover:text-rose-800 hover:bg-rose-50 transition cursor-pointer"
                            title={formData.troubleshooters.length > 3 ? 'ลบรายการนี้' : 'ล้างรายชื่อช่องนี้'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Manual Editor (only when pencil clicked) */}
                    {isEditing && (
                      <div
                        className="px-3 pb-3 pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 bg-slate-50"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          value={ts.name}
                          onChange={(e) => handleTSChange(index, 'name', e.target.value)}
                          placeholder="ชื่อ-นามสกุล"
                          className="sm:col-span-5 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:border-purple-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={ts.position}
                          onChange={(e) => handleTSChange(index, 'position', e.target.value)}
                          placeholder="ตำแหน่ง"
                          className="sm:col-span-2 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 text-center focus:border-purple-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={ts.phone}
                          onChange={(e) => handleTSChange(index, 'phone', e.target.value)}
                          placeholder="เบอร์โทร"
                          className="sm:col-span-5 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-amber-800 font-mono focus:border-purple-500 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Fast Searchable Tap-to-Select Technician Grid */}
            <div className="pt-2 border-t border-slate-200 space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={techSearch}
                    onChange={(e) => setTechSearch(e.target.value)}
                    placeholder="ค้นหาชื่อหรือเบอร์ช่าง..."
                    className="w-full bg-white border border-slate-300 rounded-lg pl-8 pr-7 py-1.5 text-xs sm:text-sm text-slate-900 focus:border-purple-500 focus:outline-none placeholder:text-slate-500"
                  />
                  {techSearch && (
                    <button
                      type="button"
                      onClick={() => setTechSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 shrink-0">
                  {(['all', 'พชง.', 'ชชง.'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setTechFilter(tab)}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                        techFilter === tab
                          ? tab === 'ชชง.'
                            ? 'bg-amber-50 text-amber-800 border border-amber-300'
                            : tab === 'พชง.'
                            ? 'bg-blue-50 text-blue-800 border border-blue-300'
                            : 'bg-purple-600 text-white'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      {tab === 'all' ? 'ทั้งหมด' : tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-52 overflow-y-auto pr-1">
                {technicianOptions.map((member) => {
                  const assignedIdx = findAssignedSlotIndex(member.name);
                  const isAssigned = assignedIdx >= 0;
                  const isPch = member.position.includes('พชง');

                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => handlePickTechnician(member)}
                      className={`px-2.5 py-2 rounded-lg border text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                        isAssigned
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-amber-400 hover:bg-slate-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{member.name}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`font-semibold ${
                              isPch ? 'text-blue-800' : 'text-amber-800'
                            }`}
                          >
                            {member.position}
                          </span>
                          <span className="font-mono">{member.phone}</span>
                        </div>
                      </div>

                      {isAssigned && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                          คนที่ {assignedIdx + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
                {technicianOptions.length === 0 && (
                  <div className="col-span-full py-4 text-center text-xs text-slate-500">
                    ไม่พบรายชื่อที่ค้นหา — กดไอคอนดินสอที่ช่องด้านบนเพื่อพิมพ์ชื่อเองได้
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Optional Extra Info (Collapsed) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowExtraInfo((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              <span>รายละเอียดเพิ่มเติม (รถปฏิบัติการ / หมายเหตุ / เบอร์สำนักงาน)</span>
              {showExtraInfo ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showExtraInfo && (
              <div className="px-4 pb-3.5 pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="sm:col-span-3">
                  <label className="block text-slate-600 font-medium mb-1 flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-purple-600" />
                    <span>รถปฏิบัติการ (ใช้ร่วมกันทั้ง 3 คน)</span>
                  </label>
                  <input
                    type="text"
                    value={sharedVehicle}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSharedVehicle(val);
                      setFormData((prev) => ({
                        ...prev,
                        troubleshooters: prev.troubleshooters.map((t) => ({
                          ...t,
                          vehiclePlate: val
                        }))
                      }));
                    }}
                    placeholder={DEFAULT_SHARED_VEHICLE}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-slate-900 focus:border-purple-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">เบอร์สำนักงานหลัก</label>
                  <input
                    type="text"
                    value={formData.mainPhone}
                    onChange={(e) => setFormData({ ...formData, mainPhone: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-slate-900 font-mono focus:border-purple-500 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-slate-500 mb-1">พื้นที่รับผิดชอบ / หมายเหตุ</label>
                  <input
                    type="text"
                    value={formData.note || ''}
                    onChange={(e) => setFormData({ ...formData, note: e.target.value })}
                    placeholder="กฟส.ฝาง (ครอบคลุม อ.ฝาง, อ.แม่อาย, อ.เวียงแหง)"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-slate-900 focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs sm:text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{formError}</span>
            </div>
          )}
        </form>

        {/* Sticky Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {isSheetConfigured ? (
              <label className="inline-flex items-center gap-2 text-emerald-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncToSheet}
                  onChange={(e) => setSyncToSheet(e.target.checked)}
                  className="rounded border-slate-300 bg-slate-50 accent-emerald-500 w-4 h-4"
                />
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>ส่งเข้า Google Sheet ทันที</span>
              </label>
            ) : (
              onOpenSheetsModal && (
                <button
                  type="button"
                  onClick={onOpenSheetsModal}
                  className="inline-flex items-center gap-1.5 text-slate-500 hover:text-emerald-800 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>ตั้งค่าเชื่อม Google Sheet</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={handleResetToDefault}
              className="text-slate-500 hover:text-slate-600 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>คืนค่าเดิม</span>
            </button>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-medium rounded-xl transition cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => handleSubmit()}
              className="px-5 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-bold rounded-xl shadow-lg shadow-slate-900/10 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              {isSyncing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>กำลังบันทึก...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{syncToSheet && isSheetConfigured ? 'บันทึก & ส่ง Sheets' : 'บันทึกข้อมูล'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
