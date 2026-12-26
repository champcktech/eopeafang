import React from 'react';
import { Copy, Printer, Edit3, BookOpen, Share2, Check, UserCheck, FileSpreadsheet, RefreshCw, Download } from 'lucide-react';

interface QuickActionStripProps {
  onOpenLineModal: () => void;
  onOpenPrintModal: () => void;
  onOpenEditModal: () => void;
  onOpenDirectoryModal: () => void;
  onOpenSafetyModal: () => void;
  onOpenSheetsModal: () => void;
  onQuickCopyLine: () => void;
  onQuickFetchSheet?: () => void;
  onExportExcel?: () => void;
  isFetchingSheet?: boolean;
  copied: boolean;
}

export const QuickActionStrip: React.FC<QuickActionStripProps> = ({
  onOpenLineModal,
  onOpenPrintModal,
  onOpenEditModal,
  onOpenDirectoryModal,
  onOpenSafetyModal,
  onOpenSheetsModal,
  onQuickCopyLine,
  onQuickFetchSheet,
  onExportExcel,
  isFetchingSheet = false,
  copied
}) => {
  return (
    <div className="bg-white/95 border-b border-slate-200 py-3 px-4 sm:px-6 lg:px-8 sticky top-0 z-30 backdrop-blur-md shadow-sm">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        {/* Left Side: Fast Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* 1. Edit Shift Button */}
          <button
            id="edit-shift-btn"
            onClick={onOpenEditModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-700 hover:bg-purple-600 text-white font-semibold text-xs sm:text-sm shadow-sm transition active:scale-95 cursor-pointer"
            title="แก้ไขข้อมูลเวร วัน เวลา ผู้สั่งการ และช่างประจำเวร"
          >
            <Edit3 className="w-4 h-4 text-amber-300" />
            <span>ลงข้อมูลเวร / แก้ไข</span>
          </button>

          {/* 2. Quick Copy LINE Message Button */}
          <button
            id="quick-copy-line-btn"
            onClick={onQuickCopyLine}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs sm:text-sm shadow-sm transition active:scale-95 cursor-pointer"
            title="คัดลอกข้อความสำหรับแชร์ลงไลน์กลุ่ม กฟส.ฝาง ทันที"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-white" />
                <span>คัดลอกสำเร็จแล้ว!</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>คัดลอกข้อความส่ง LINE</span>
              </>
            )}
          </button>

          {/* 3. Google Sheets Integration Button */}
          <button
            id="open-google-sheets-btn"
            onClick={onOpenSheetsModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs sm:text-sm font-medium transition active:scale-95 cursor-pointer"
            title="บันทึกข้อมูลตารางเวรนี้ลง Google Sheets หรือดึงข้อมูลล่าสุด"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Google Sheets</span>
          </button>

          {/* 4. Excel Download Button */}
          {onExportExcel && (
            <button
              id="quick-export-excel-btn"
              onClick={onExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs sm:text-sm font-medium transition active:scale-95 cursor-pointer"
              title="ดาวน์โหลดตารางเวรเป็นไฟล์ Microsoft Excel (.xlsx) ทันที"
            >
              <Download className="w-4 h-4 text-teal-600" />
              <span>ส่งออก Excel</span>
            </button>
          )}

          {/* 5. Quick Sync / Pull from Sheet Button */}
          {onQuickFetchSheet && (
            <button
              id="quick-fetch-sheet-btn"
              onClick={onQuickFetchSheet}
              disabled={isFetchingSheet}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs sm:text-sm font-medium transition active:scale-95 cursor-pointer disabled:opacity-50"
              title="ดึงข้อมูลตารางเวรแถวล่าสุดจาก Google Sheets มาแสดงทันที"
            >
              <RefreshCw className={`w-4 h-4 text-sky-600 ${isFetchingSheet ? 'animate-spin' : ''}`} />
              <span>{isFetchingSheet ? 'กำลังดึงข้อมูล...' : 'ดึงเวรล่าสุดจาก Sheets'}</span>
            </button>
          )}

          {/* 6. Directory & Presets Selector Button */}
          <button
            id="open-directory-btn"
            onClick={onOpenDirectoryModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-xs sm:text-sm transition cursor-pointer font-medium"
            title="เปิดทำเนียบรายชื่อพนักงาน กฟส.ฝาง และเลือกชุดเวร"
          >
            <UserCheck className="w-4 h-4 text-purple-600" />
            <span>ตัวเลือกรายชื่อ & ชุดเวร</span>
          </button>

          {/* 7. Preview & Customize LINE message */}
          <button
            id="preview-line-btn"
            onClick={onOpenLineModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs sm:text-sm transition cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-purple-600" />
            <span className="hidden sm:inline">ดูตัวอย่างข้อความ</span>
            <span className="sm:hidden">ดูข้อความ</span>
          </button>

          {/* 8. Print/Export Poster */}
          <button
            id="print-poster-btn"
            onClick={onOpenPrintModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs sm:text-sm transition cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-blue-600" />
            <span>พิมพ์ใบเวร</span>
          </button>

          {/* 9. Safety guidelines */}
          <button
            id="safety-guide-btn"
            onClick={onOpenSafetyModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs sm:text-sm transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-600" />
            <span className="hidden sm:inline">แนวทางปลอดภัย</span>
          </button>
        </div>
      </div>
    </div>
  );
};
