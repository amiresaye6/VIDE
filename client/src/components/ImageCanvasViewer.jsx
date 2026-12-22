import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Crop,
  Hand,
  Loader2,
  Maximize2,
  RotateCcw,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export default function ImageCanvasViewer({
  imageUrl,
  filename,
  chapterIndex,
  totalChapters,
  chapterPageIndex,
  chapterTotalPages,
  onFirstPage,
  onPrevPage,
  onNextPage,
  onLastPage,
  onPrevChapter,
  onNextChapter,
  fields,
  activeFieldIndex,
  boxesOnPage,
  onSelectFieldIndex,
  onBoxDrawn,
  onClearActiveBox,
  ocrBusy,
}) {
  const stageRef = useRef(null);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const [transform, setTransform] = useState({ tx: 0, ty: 0, scale: 1 });
  const [toolMode, setToolMode] = useState('ocr'); // 'ocr' | 'pan'
  const [spacePressed, setSpacePressed] = useState(false);

  const [dragPan, setDragPan] = useState(null);
  const [drawStart, setDrawStart] = useState(null);
  const [drawCurrent, setDrawCurrent] = useState(null);

  const activeField = fields[activeFieldIndex] || null;
  const activeColor = activeField?.colorHex || '#EF4444';
  const effectivePan = toolMode === 'pan' || spacePressed;

  const fitToScreen = useCallback((w, h) => {
    const stage = stageRef.current;
    if (!stage || !w || !h) return;
    const rect = stage.getBoundingClientRect();
    const pad = 28;
    const scale = clamp(
      Math.min((rect.width - pad) / w, (rect.height - pad) / h),
      0.1,
      4
    );
    const tx = (rect.width - w * scale) / 2;
    const ty = (rect.height - h * scale) / 2;
    setTransform({ tx, ty, scale });
  }, []);

  const reset100 = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || !imgSize.w || !imgSize.h) return;
    const rect = stage.getBoundingClientRect();
    setTransform({
      tx: (rect.width - imgSize.w) / 2,
      ty: (rect.height - imgSize.h) / 2,
      scale: 1,
    });
  }, [imgSize]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const handleImageLoad = (e) => {
    const w = e.currentTarget.naturalWidth;
    const h = e.currentTarget.naturalHeight;
    setImgSize({ w, h });
    fitToScreen(w, h);
  };

  const zoomAtPoint = useCallback((factor, clientX = null, clientY = null) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cx = clientX !== null ? clientX - rect.left : rect.width / 2;
    const cy = clientY !== null ? clientY - rect.top : rect.height / 2;

    setTransform((prev) => {
      const nextScale = clamp(prev.scale * factor, 0.1, 8);
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        tx: cx - (cx - prev.tx) * ratio,
        ty: cy - (cy - prev.ty) * ratio,
      };
    });
  }, []);

  const handleWheel = (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    zoomAtPoint(factor, e.clientX, e.clientY);
  };

  const clientToNormalized = (clientX, clientY) => {
    const stage = stageRef.current;
    if (!stage || !imgSize.w || !imgSize.h) return null;
    const rect = stage.getBoundingClientRect();
    const localX = (clientX - rect.left - transform.tx) / transform.scale;
    const localY = (clientY - rect.top - transform.ty) / transform.scale;
    return {
      x: clamp(localX / imgSize.w, 0, 1),
      y: clamp(localY / imgSize.h, 0, 1),
    };
  };

  const handlePointerDown = (e) => {
    if (!imgSize.w) return;
    if (e.button === 1 || e.button === 2 || effectivePan) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragPan({
        startX: e.clientX,
        startY: e.clientY,
        origTx: transform.tx,
        origTy: transform.ty,
      });
      return;
    }

    if (e.button === 0 && activeField) {
      const pt = clientToNormalized(e.clientX, e.clientY);
      if (!pt) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrawStart(pt);
      setDrawCurrent(pt);
    }
  };

  const handlePointerMove = (e) => {
    if (dragPan) {
      setTransform((prev) => ({
        ...prev,
        tx: dragPan.origTx + (e.clientX - dragPan.startX),
        ty: dragPan.origTy + (e.clientY - dragPan.startY),
      }));
      return;
    }
    if (drawStart) {
      const pt = clientToNormalized(e.clientX, e.clientY);
      if (pt) setDrawCurrent(pt);
    }
  };

  const handlePointerUp = () => {
    if (dragPan) {
      setDragPan(null);
      return;
    }
    if (drawStart && drawCurrent && activeField) {
      const x = Math.min(drawStart.x, drawCurrent.x);
      const y = Math.min(drawStart.y, drawCurrent.y);
      const width = Math.abs(drawCurrent.x - drawStart.x);
      const height = Math.abs(drawCurrent.y - drawStart.y);

      setDrawStart(null);
      setDrawCurrent(null);

      if (width * imgSize.w >= 8 && height * imgSize.h >= 8) {
        onBoxDrawn({
          fieldId: activeField.id,
          pageFilename: filename,
          x,
          y,
          width,
          height,
        });
      }
    }
  };

  const draftRect =
    drawStart && drawCurrent
      ? {
          x: Math.min(drawStart.x, drawCurrent.x),
          y: Math.min(drawStart.y, drawCurrent.y),
          width: Math.abs(drawCurrent.x - drawStart.x),
          height: Math.abs(drawCurrent.y - drawStart.y),
        }
      : null;

  const hasActiveBox = Boolean(
    activeField && boxesOnPage.some((b) => b.fieldId === activeField.id)
  );

  return (
    <div className="viewer-pane">
      {/* Toolbar */}
      <div className="viewer-toolbar">
        {/* Chapter & Page Nav */}
        <div className="viewer-toolbar-group">
          <button
            className="viewer-btn"
            onClick={onPrevChapter}
            disabled={chapterIndex <= 1}
            title="الفصل السابق (PageUp)"
          >
            <ChevronsRight size={14} /> الفصل
          </button>
          <button
            className="viewer-btn"
            onClick={onFirstPage}
            disabled={chapterPageIndex <= 0}
            title="أول صفحة في الفصل (Home)"
          >
            <ChevronsRight size={14} />
          </button>
          <button
            className="viewer-btn"
            onClick={onPrevPage}
            disabled={chapterPageIndex <= 0}
            title="الصفحة السابقة"
          >
            <ChevronRight size={14} />
          </button>

          <span style={{ fontSize: 12, padding: '0 6px', color: '#cbd5e1', whiteSpace: 'nowrap' }}>
            صفحة <strong>{chapterPageIndex + 1}</strong> / {chapterTotalPages}{' '}
            <span style={{ color: '#94a3b8' }} dir="ltr">
              ({filename})
            </span>
          </span>

          <button
            className="viewer-btn"
            onClick={onNextPage}
            disabled={chapterPageIndex >= chapterTotalPages - 1}
            title="الصفحة التالية"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            className="viewer-btn"
            onClick={onLastPage}
            disabled={chapterPageIndex >= chapterTotalPages - 1}
            title="آخر صفحة في الفصل (End)"
          >
            <ChevronsLeft size={14} />
          </button>
          <button
            className="viewer-btn"
            onClick={onNextChapter}
            disabled={chapterIndex >= totalChapters}
            title="الفصل التالي (PageDown)"
          >
            الفصل <ChevronsLeft size={14} />
          </button>
        </div>

        {/* Zoom & Tool Mode */}
        <div className="viewer-toolbar-group">
          <button
            className={`viewer-btn ${!effectivePan ? 'active' : ''}`}
            onClick={() => setToolMode('ocr')}
            title="وضع تحديد مربع القراءة OCR"
          >
            <Crop size={13} />
            <span>مربع OCR</span>
            {activeField && (
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 2,
                  background: activeColor,
                  border: '1px solid #fff',
                }}
              />
            )}
          </button>
          <button
            className={`viewer-btn ${effectivePan ? 'active' : ''}`}
            onClick={() => setToolMode('pan')}
            title="وضع التحريك (أو اضغط مطولاً على Space / زر الفأرة الأيمن)"
          >
            <Hand size={13} /> تحريك
          </button>

          <button className="viewer-btn" onClick={() => zoomAtPoint(1 / 1.2)} title="تصغير">
            <ZoomOut size={14} />
          </button>
          <span
            style={{ fontSize: 12, minWidth: 44, textAlign: 'center', color: '#cbd5e1' }}
            dir="ltr"
          >
            {Math.round(transform.scale * 100)}%
          </span>
          <button className="viewer-btn" onClick={() => zoomAtPoint(1.2)} title="تكبير">
            <ZoomIn size={14} />
          </button>
          <button
            className="viewer-btn"
            onClick={() => fitToScreen(imgSize.w, imgSize.h)}
            title="ملاءمة للشاشة"
          >
            <Maximize2 size={13} /> ملاءمة
          </button>
          <button className="viewer-btn" onClick={reset100} title="الحجم الأصلي 100%">
            <RotateCcw size={13} /> 100%
          </button>
          {hasActiveBox && (
            <button
              className="viewer-btn"
              onClick={() => onClearActiveBox(activeField.id)}
              title="مسح مربع التحديد للحقل النشط"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Stage */}
      <div
        ref={stageRef}
        className="viewer-stage"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          cursor: dragPan
            ? 'grabbing'
            : effectivePan
            ? 'grab'
            : activeField
            ? 'crosshair'
            : 'default',
        }}
      >
        {/* Prominent Model Working Overlay */}
        {ocrBusy && (
          <div className="ocr-loading-overlay">
            <Loader2 size={18} className="spin" color="#60a5fa" />
            <span>
              جاري استخراج النص عبر PaddleOCR
              {activeField ? ` لحقل «${activeField.label}»` : ''}...
            </span>
          </div>
        )}

        {imageUrl && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              transform: `translate(${transform.tx}px, ${transform.ty}px) scale(${transform.scale})`,
              transformOrigin: '0 0',
              width: imgSize.w || 'auto',
              height: imgSize.h || 'auto',
            }}
          >
            <img
              src={imageUrl}
              alt={filename}
              draggable={false}
              onLoad={handleImageLoad}
              style={{
                display: 'block',
                maxWidth: 'none',
                boxShadow: '0 10px 35px rgba(0,0,0,0.45)',
              }}
            />

            {/* Color-coded OCR boxes */}
            {imgSize.w > 0 && (
              <svg
                viewBox={`0 0 ${imgSize.w} ${imgSize.h}`}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: imgSize.w,
                  height: imgSize.h,
                  pointerEvents: 'none',
                }}
              >
                {boxesOnPage.map((box, boxIdx) => {
                  const fIdx = fields.findIndex((f) => f.id === box.fieldId);
                  if (fIdx === -1) return null;
                  const f = fields[fIdx];
                  const isActive = fIdx === activeFieldIndex;
                  const bx = box.x * imgSize.w;
                  const by = box.y * imgSize.h;
                  const bw = box.width * imgSize.w;
                  const bh = box.height * imgSize.h;
                  const strokeW = Math.max(2, 2.5 / transform.scale);
                  const fontSize = Math.max(12, 13 / transform.scale);
                  const orderIndex = box.selectionOrder || 1;
                  const orderLabel = String(orderIndex);
                  const badgeH = fontSize * 1.3;
                  const badgeW = Math.max(
                    badgeH,
                    fontSize * (0.65 + orderLabel.length * 0.6)
                  );
                  const badgeY = by - badgeH >= 0 ? by - badgeH : by;
                  const boxKey = box.id
                    ? `box-${box.id}`
                    : `${box.fieldId}-${orderIndex}-${boxIdx}`;

                  return (
                    <g
                      key={boxKey}
                      style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                      onPointerDown={(ev) => {
                        if (!effectivePan && ev.button === 0) {
                          ev.stopPropagation();
                          onSelectFieldIndex(fIdx);
                        }
                      }}
                    >
                      <rect
                        x={bx}
                        y={by}
                        width={bw}
                        height={bh}
                        fill={f.colorHex}
                        fillOpacity={isActive ? 0.16 : 0.09}
                        stroke={f.colorHex}
                        strokeWidth={isActive ? strokeW * 1.4 : strokeW}
                      />
                      <rect
                        x={bx}
                        y={badgeY}
                        width={badgeW}
                        height={badgeH}
                        rx={3 / transform.scale}
                        fill={f.colorHex}
                      />
                      <text
                        x={bx + badgeW / 2}
                        y={badgeY + badgeH / 2}
                        dy="0.35em"
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize={fontSize * 0.85}
                        fontWeight="700"
                        style={{ direction: 'ltr' }}
                      >
                        {orderLabel}
                      </text>
                    </g>
                  );
                })}

                {draftRect && activeField && (
                  <rect
                    x={draftRect.x * imgSize.w}
                    y={draftRect.y * imgSize.h}
                    width={draftRect.width * imgSize.w}
                    height={draftRect.height * imgSize.h}
                    fill={activeColor}
                    fillOpacity={0.18}
                    stroke={activeColor}
                    strokeWidth={Math.max(2, 3 / transform.scale)}
                    strokeDasharray={`${6 / transform.scale} ${4 / transform.scale}`}
                  />
                )}
              </svg>
            )}
          </div>
        )}

        {/* Floating helper */}
        <div
          style={{
            position: 'absolute',
            bottom: 10,
            right: 12,
            background: 'rgba(15, 23, 42, 0.82)',
            color: '#e2e8f0',
            padding: '5px 11px',
            borderRadius: 6,
            fontSize: 12,
            pointerEvents: 'none',
          }}
        >
          {ocrBusy
            ? 'جاري تحليل المنطقة المحددة...'
            : activeField
            ? `ارسم مربعاً لحقل «${activeField.label}» (#${activeFieldIndex + 1}) · عجلة الفأرة: تكبير/تصغير · Space أو الزر الأيمن: تحريك`
            : 'قم بإعداد حقول العقد أولاً لتفعيل التحديد'}
        </div>
      </div>
    </div>
  );
}
