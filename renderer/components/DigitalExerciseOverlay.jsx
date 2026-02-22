import React, { useState, useRef, useEffect } from 'react';
import { IoMdClose } from 'react-icons/io';
import { RxCornerBottomRight } from 'react-icons/rx';

export default function DigitalExerciseOverlay({ codeText, isGenerating, captionText, onClose }) {
  // Size: 1/2 of the screen width for more room for code/game
  const [size, setSize] = useState({ width: window.innerWidth * 0.5, height: window.innerHeight * 0.6 });
  // Position: centered roughly
  const [position, setPosition] = useState({ 
    x: (window.innerWidth - (window.innerWidth * 0.5)) / 2, 
    y: (window.innerHeight - (window.innerHeight * 0.6)) / 2 
  });
  
  const [activeTab, setActiveTab] = useState('code'); // 'code' | 'run'
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);

  const dragRef = useRef(null);
  const resizeRef = useRef(null);
  const codeEndRef = useRef(null);

  const currentSize = isFullscreen ? { width: window.innerWidth, height: window.innerHeight } : size;
  const currentPosition = isFullscreen ? { x: 0, y: 0 } : position;

  // Auto-switch to Run tab when generation finishes
  useEffect(() => {
    if (!isGenerating && codeText.trim().length > 0) {
      setActiveTab('run');
    } else if (isGenerating) {
      setActiveTab('code');
    }
  }, [isGenerating, codeText]);

  // Auto-scroll code view
  useEffect(() => {
    if (activeTab === 'code' && codeEndRef.current) {
      codeEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [codeText, activeTab]);

  const handleDragDown = (e) => {
    if (isFullscreen) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startPosX: position.x,
      startPosY: position.y
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragMove = (e) => {
    if (dragRef.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setPosition({
        x: dragRef.current.startPosX + dx,
        y: dragRef.current.startPosY + dy
      });
    }
  };

  const handleDragUp = (e) => {
    dragRef.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleResizeDown = (e) => {
    if (isFullscreen) return;
    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startWidth: size.width,
      startHeight: size.height
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizeMove = (e) => {
    if (resizeRef.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
      const dx = e.clientX - resizeRef.current.startX;
      const dy = e.clientY - resizeRef.current.startY;
      setSize({
        width: Math.max(300, resizeRef.current.startWidth + dx),
        height: Math.max(250, resizeRef.current.startHeight + dy)
      });
    }
  };

  const handleResizeUp = (e) => {
    resizeRef.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // Re-enable pointer events for the electron window while interacting with overlay
  const handleMouseEnter = () => {
    if (typeof window !== 'undefined' && window.ipc) window.ipc.send('set-ignore-mouse-events', false);
  };
  
  const handleMouseLeave = () => {
    if (typeof window !== 'undefined' && window.ipc) window.ipc.send('set-ignore-mouse-events', true, { forward: true });
  };

  return (
    <div
      style={{
        position: 'absolute',
        top: currentPosition.y,
        left: currentPosition.x,
        width: currentSize.width,
        height: currentSize.height,
        backgroundColor: 'rgba(30, 30, 35, 0.95)',
        borderRadius: isFullscreen ? '0px' : '12px',
        boxShadow: isFullscreen ? 'none' : '0 15px 40px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.1)',
        display: 'flex',
        flexDirection: 'column',
        zIndex: 100,
        overflow: 'hidden',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        pointerEvents: 'auto',
        animation: 'fadeIn 0.5s ease-out'
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* Header Bar: Drag Handle + Tabs + Close */}
      <div
        onPointerDown={handleDragDown}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragUp}
        style={{
          height: '40px',
          backgroundColor: '#2a2a30',
          borderBottom: '1px solid #3a3a40',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '0 8px',
          cursor: 'grab',
          userSelect: 'none'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ display: 'flex', gap: '4px', opacity: 0.5, color: '#aaa' }}>
             {/* Drag Dots icon */}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
               <circle cx="8" cy="4" r="2" />
               <circle cx="16" cy="4" r="2" />
               <circle cx="8" cy="12" r="2" />
               <circle cx="16" cy="12" r="2" />
               <circle cx="8" cy="20" r="2" />
               <circle cx="16" cy="20" r="2" />
            </svg>
          </div>
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#eee', fontFamily: 'system-ui, sans-serif' }}>
            Generative Digital Exercise
          </span>
        </div>
        
        {/* Center Tabs */}
        <div style={{ display: 'flex', background: '#1e1e24', borderRadius: '6px', overflow: 'hidden', padding: '2px', marginLeft: '-5%' }} onPointerDown={(e) => e.stopPropagation()}>
          <button
            onClick={() => setActiveTab('code')}
            style={{
              background: activeTab === 'code' ? '#444' : 'transparent',
              color: activeTab === 'code' ? '#fff' : '#888',
              border: 'none',
              padding: '4px 12px',
              fontSize: '11px',
              fontWeight: 600,
              borderRadius: '4px',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
          >
            Code
          </button>
          <button
            onClick={() => !isGenerating && setActiveTab('run')}
            disabled={isGenerating}
            style={{
              background: activeTab === 'run' ? '#4a90e2' : 'transparent',
              color: activeTab === 'run' ? '#fff' : '#888',
              border: 'none',
              padding: '4px 12px',
              fontSize: '11px',
              fontWeight: 600,
              borderRadius: '4px',
              cursor: isGenerating ? 'not-allowed' : 'pointer',
              opacity: isGenerating ? 0.5 : 1,
              transition: 'all 0.2s'
            }}
          >
            Run
          </button>
        </div>

        <div onPointerDown={(e) => e.stopPropagation()} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {/* Zoom Controls */}
          <div style={{ display: activeTab === 'run' ? 'flex' : 'none', gap: '2px', background: '#1e1e24', borderRadius: '4px', padding: '2px' }}>
            <button
              onClick={() => setZoomLevel(z => Math.max(0.2, z - 0.1))}
              style={{ background: 'transparent', border: 'none', color: '#aaa', cursor: 'pointer', padding: '2px 6px', fontSize: '14px', lineHeight: '100%' }}
              title="Zoom Out"
            >-</button>
            <span style={{ fontSize: '10px', color: '#888', display: 'flex', alignItems: 'center', padding: '0 4px' }}>
              {Math.round(zoomLevel * 100)}%
            </span>
            <button
              onClick={() => setZoomLevel(z => Math.min(3, z + 0.1))}
              style={{ background: 'transparent', border: 'none', color: '#aaa', cursor: 'pointer', padding: '2px 6px', fontSize: '14px', lineHeight: '100%' }}
              title="Zoom In"
            >+</button>
          </div>

          <button 
            onClick={() => setIsFullscreen(!isFullscreen)}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#aaa',
              transition: 'color 0.2s'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = '#fff'}
            onMouseLeave={(e) => e.currentTarget.style.color = '#aaa'}
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          >
            {isFullscreen ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/>
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
              </svg>
            )}
          </button>
          <button 
            onClick={onClose}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#aaa',
              transition: 'color 0.2s'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = '#fff'}
            onMouseLeave={(e) => e.currentTarget.style.color = '#aaa'}
          >
            <IoMdClose size={18} />
          </button>
        </div>
      </div>

      {/* Content Area */}
      <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {activeTab === 'code' && (
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px', backgroundColor: '#1e1e24' }}>
            <pre style={{ 
              margin: 0, 
              color: '#a9b7c6', 
              fontFamily: 'monospace', 
              fontSize: '13px',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all'
            }}>
              <code>
                {codeText}
                {isGenerating && (
                  <span style={{ animation: 'blink 1s step-end infinite', marginLeft: '4px' }}>▋</span>
                )}
                <div ref={codeEndRef} />
              </code>
            </pre>
          </div>
        )}
        
        {activeTab === 'run' && (
          <div style={{ flex: 1, backgroundColor: '#fff', border: 'none', overflow: 'hidden', position: 'relative' }}>
            <iframe 
              srcDoc={codeText} 
              sandbox="allow-scripts"
              style={{ 
                width: `${100 / zoomLevel}%`, 
                height: `${100 / zoomLevel}%`, 
                border: 'none',
                transform: `scale(${zoomLevel})`,
                transformOrigin: 'top left',
                position: 'absolute',
                top: 0,
                left: 0
              }}
              title="Digital Exercise Engine"
            />
          </div>
        )}
      </div>
      
      {captionText && (
        <div style={{
          padding: '8px 12px',
          backgroundColor: '#2a2a30',
          borderTop: '1px solid #3a3a40',
          fontSize: '12px',
          color: '#ccc',
          fontFamily: 'system-ui, sans-serif',
          textAlign: 'center',
          maxHeight: '60px',
          overflowY: 'auto'
        }}>
          {captionText}
        </div>
      )}

      {/* Resize Handle */}
      {!isFullscreen && (
        <div
          onPointerDown={handleResizeDown}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeUp}
          style={{
            position: 'absolute',
            bottom: 0,
            right: 0,
            width: '24px',
            height: '24px',
            cursor: 'se-resize',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'flex-end',
            padding: '4px',
            color: '#666'
          }}
        >
          <RxCornerBottomRight size={14} />
        </div>
      )}

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0; }
        }
      `}</style>
    </div>
  );
}
