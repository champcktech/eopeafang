import React, { useState, useEffect } from 'react';
import { ShieldAlert, Zap, PhoneCall, Clock, Calendar, Radio, MapPin, RefreshCw } from 'lucide-react';
import { ShiftInfo } from '../types';

interface HeaderProps {
  shift: ShiftInfo;
  onOpenLineModal: () => void;
  onOpenPrintModal: () => void;
  onOpenEditModal: () => void;
  lastSyncTime?: string | null;
  onQuickSync?: () => void;
  isSyncing?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  shift,
  lastSyncTime,
  onQuickSync,
  isSyncing = false
}) => {
  const [currentTime, setCurrentTime] = useState<string>('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('th-TH', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      setCurrentTime(timeStr);
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="relative overflow-hidden bg-gradient-to-br from-white via-purple-50/50 to-slate-50 border-b border-purple-200/80 text-slate-900 pb-6 pt-4 px-4 sm:px-6 lg:px-8 shadow-sm">
      {/* Soft decorative ambient accents */}
      <div className="absolute top-0 right-1/4 w-96 h-96 bg-purple-200/30 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -top-12 -left-12 w-64 h-64 bg-amber-200/30 rounded-full blur-2xl pointer-events-none" />

      <div className="max-w-7xl mx-auto relative">
        {/* Top Emergency Hotlines Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/80 text-xs sm:text-sm">
          <div className="flex items-center gap-2 text-slate-700 flex-wrap">
            <span className="flex h-2.5 w-2.5 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span className="font-semibold text-emerald-700">ระบบเวรปฏิบัติการแบบเรียลไทม์</span>
            <span className="text-slate-300 hidden sm:inline">|</span>
            {lastSyncTime ? (
              <button
                type="button"
                onClick={onQuickSync}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-medium transition cursor-pointer"
                title="คลิกเพื่อซิงค์ข้อมูลล่าสุดจาก Google Sheets อีกครั้ง"
              >
                <RefreshCw className={`w-3 h-3 text-emerald-600 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>ซิงค์ Sheets แล้ว (ล่าสุด {lastSyncTime})</span>
              </button>
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1 text-slate-500">
                <MapPin className="w-3.5 h-3.5 text-amber-600" />
                {shift.location}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <a
              id="header-call-station"
              href={`tel:${shift.mainPhone.replace(/[^0-9]/g, '')}`}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-full text-purple-800 transition font-medium"
            >
              <PhoneCall className="w-3.5 h-3.5 text-purple-600" />
              <span>เบอร์สำนักงาน: <strong>{shift.mainPhone}</strong></span>
            </a>
            <a
              id="header-call-1129"
              href={`tel:${shift.peaCallCenter}`}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-400 hover:bg-amber-500 text-slate-950 rounded-full font-bold transition shadow-sm"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-slate-950" />
              <span>สายด่วน <strong>{shift.peaCallCenter}</strong></span>
            </a>
          </div>
        </div>

        {/* Main Title & Shift Info Banner */}
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8">
            <div className="flex items-center gap-3.5 mb-2">
              {/* PEA Stylized Logo Badge */}
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-purple-700 to-purple-500 p-0.5 shadow-md flex-shrink-0 flex items-center justify-center">
                <div className="w-full h-full bg-white rounded-[14px] flex flex-col items-center justify-center relative overflow-hidden">
                  <div className="absolute inset-0 bg-purple-50" />
                  <Zap className="w-7 h-7 text-amber-500 fill-amber-400 relative z-10" />
                  <span className="text-[9px] font-black tracking-tighter text-purple-800 relative z-10">PEA</span>
                </div>
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 text-xs font-semibold rounded-md bg-purple-100 text-purple-800 border border-purple-200">
                    การไฟฟ้าส่วนภูมิภาค
                  </span>
                  <span className="px-2.5 py-0.5 text-xs font-semibold rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                    {shift.stationName} ฝาง
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <Radio className="w-3 h-3 animate-pulse text-emerald-600" />
                    พร้อมรับแจ้งเหตุ 24 ชม.
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-slate-900 mt-1">
                  โปรแกรมบันทึกข้อมูลเวรแก้ {shift.stationName}
                </h1>
              </div>
            </div>

            {/* Date & Shift Schedule */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 mt-3 text-sm text-slate-700">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 shadow-sm">
                <Calendar className="w-4 h-4 text-purple-600" />
                <span>
                  ประจำวัน<strong>{shift.dayOfWeek}</strong> ที่ <strong>{shift.dayNumber}</strong> เดือน <strong>{shift.month}</strong> พ.ศ. <strong>{shift.yearBE}</strong>
                </span>
              </div>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 shadow-sm">
                <Clock className="w-4 h-4 text-amber-600" />
                <span>
                  เวลาปฏิบัติงาน: <strong className="text-amber-800 font-bold">{shift.timeRange}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Right Status Card & Digital Clock */}
          <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col items-start lg:items-end justify-center gap-3">
            <div className="w-full sm:w-auto lg:w-full bg-white border border-purple-200/80 rounded-xl p-3.5 shadow-sm flex items-center justify-between gap-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">เวลาปัจจุบัน</div>
                <div className="text-2xl font-mono font-bold text-purple-800 tracking-wider">
                  {currentTime || '16:30:00'} <span className="text-xs font-normal text-slate-500">น.</span>
                </div>
              </div>
              <div className="text-right">
                <span className="inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                  {shift.shiftName}
                </span>
                <div className="text-[11px] text-slate-500 mt-1">กฟส.ฝาง</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
