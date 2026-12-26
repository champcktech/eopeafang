import React, { useState } from 'react';
import { Phone, Copy, Check, Download, Wrench, Truck } from 'lucide-react';
import { DutyOfficer } from '../types';
import { getPositionBadge, downloadVCard, copyTextToClipboard } from '../utils/helpers';
import { DEFAULT_PERSONNEL_DIRECTORY } from '../data/initialData';
import { isVehicleString } from '../services/googleSheetsService';

interface TroubleshooterCardProps {
  officer: DutyOfficer;
  index: number;
  stationName: string;
  onStatusChange?: (id: string, status: DutyOfficer['status']) => void;
}

export const TroubleshooterCard: React.FC<TroubleshooterCardProps> = ({
  officer,
  index,
  stationName
}) => {
  const [copied, setCopied] = useState(false);
  const positionInfo = getPositionBadge(officer.position);

  let displayPhone = officer.phone;
  const digitsOnly = displayPhone.replace(/[^0-9]/g, '');
  if (digitsOnly.length < 8) {
    const found = DEFAULT_PERSONNEL_DIRECTORY.find((m) => m.name.includes(officer.name) || officer.name.includes(m.name));
    if (found) {
      displayPhone = found.phone;
    }
  }

  const handleCopy = async () => {
    const success = await copyTextToClipboard(displayPhone);
    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownload = () => {
    downloadVCard({ ...officer, phone: displayPhone }, stationName);
  };

  const getStatusDisplay = () => {
    switch (officer.status) {
      case 'dispatched':
        return {
          label: 'ออกปฏิบัติงานนอกพื้นที่',
          color: 'bg-amber-50 text-amber-800 border-amber-200'
        };
      case 'break':
        return {
          label: 'พักเวร / สแตนด์บาย',
          color: 'bg-slate-100 text-slate-600 border-slate-200'
        };
      case 'on_duty':
      default:
        return {
          label: 'พร้อมปฏิบัติงาน',
          color: 'bg-emerald-50 text-emerald-700 border-emerald-200'
        };
    }
  };

  const statusDisplay = getStatusDisplay();

  return (
    <div
      id={`troubleshooter-card-${index + 1}`}
      className="relative flex flex-col justify-between rounded-2xl bg-white border border-slate-200 hover:border-purple-300 p-5 shadow-sm hover:shadow-md transition duration-200 group"
    >
      {/* Top Bar: Numbering badge & Position Badge */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-purple-100 text-purple-800 font-mono font-bold text-sm border border-purple-200">
              #{index + 1}
            </span>
            <span
              className={`text-xs px-2.5 py-0.5 rounded-md font-semibold border ${positionInfo.color}`}
              title={positionInfo.desc}
            >
              {officer.position}
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${statusDisplay.color}`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {statusDisplay.label}
          </span>
        </div>

        {/* Officer Name & Role */}
        <div className="mb-4">
          <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight group-hover:text-purple-800 transition">
            {officer.name}
          </h3>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <p className="text-xs text-slate-500 flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-amber-600" />
              <span>{officer.roleTitle || 'พนักงานแก้ไฟฟ้าขัดข้อง'}</span>
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-purple-50 border border-purple-200 text-purple-700 font-medium">
              <Truck className="w-3 h-3 text-purple-600" />
              <span>
                {officer.vehiclePlate &&
                isVehicleString(officer.vehiclePlate) &&
                !officer.vehiclePlate.includes('คันที่')
                  ? officer.vehiclePlate
                  : 'รถแก้กระแสไฟฟ้าขัดข้อง'}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Contact Section & Phone */}
      <div className="pt-3 border-t border-slate-100">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs text-slate-500">เบอร์โทรศัพท์ติดต่อ:</span>
          <div className="flex items-center gap-1.5">
            <span className="text-lg font-mono font-bold text-purple-800 tracking-wider">
              {displayPhone}
            </span>
            <button
              id={`copy-phone-ts-${index + 1}`}
              onClick={handleCopy}
              className="p-1.5 rounded-md bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 transition cursor-pointer"
              title="คัดลอกเบอร์โทรศัพท์"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-2 mt-2">
          <a
            id={`call-ts-${index + 1}`}
            href={`tel:${displayPhone.replace(/[^0-9]/g, '')}`}
            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs sm:text-sm shadow-sm transition active:scale-95 text-center"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>โทรออก</span>
          </a>

          <button
            id={`vcard-ts-${index + 1}`}
            onClick={handleDownload}
            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 font-medium text-xs sm:text-sm transition cursor-pointer text-center"
            title="บันทึกผู้ติดต่อลงสมุดโทรศัพท์"
          >
            <Download className="w-3.5 h-3.5 text-purple-600" />
            <span>บันทึกเบอร์</span>
          </button>
        </div>
      </div>
    </div>
  );
};
