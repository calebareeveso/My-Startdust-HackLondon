import React, { useState, useRef, useEffect } from 'react';
import { IoMdClose } from 'react-icons/io';
import { RxCornerBottomRight } from 'react-icons/rx';

export default function WhiteboardOverlay({ imageUrl, captionText, onClose }) {
  // Size: 3/8 of the screen width (between 1/4 and 2/4)
  const [size, setSize] = useState({ width: window.innerWidth * (3/8), height: (window.innerWidth * (3/8)) * (5/8) + 40 });
  // Position: top right with 24px padding on top and right
  const [position, setPosition] = useState({ x: window.innerWidth - (window.innerWidth * (3/8)) - 24, y: 24 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const dragRef = useRef(null);
  const resizeRef = useRef(null);
  
  const currentSize = isFullscreen ? { width: window.innerWidth, height: window.innerHeight } : size;
  const currentPosition = isFullscreen ? { x: 0, y: 0 } : position;
  
  // Calculate initial position to be top right if not already moved
  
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
        width: Math.max(200, resizeRef.current.startWidth + dx),
        height: Math.max(150, resizeRef.current.startHeight + dy)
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
        backgroundColor: 'rgba(255, 255, 255, 0.95)',
        borderRadius: isFullscreen ? '0px' : '12px',
        boxShadow: isFullscreen ? 'none' : '0 10px 30px rgba(0,0,0,0.3), 0 0 0 1px rgba(255,255,255,0.2)',
        display: 'flex',
        flexDirection: 'column',
        zIndex: 100,
        overflow: 'hidden',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
        pointerEvents: 'auto',
        animation: 'fadeIn 0.5s ease-out'
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* Header Bar: Drag Handle + Close */}
      <div
        onPointerDown={handleDragDown}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragUp}
        style={{
          height: '32px',
          backgroundColor: '#f5f5f5',
          borderBottom: '1px solid #e0e0e0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '0 8px',
          cursor: 'grab',
          userSelect: 'none'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ display: 'flex', gap: '4px', opacity: 0.5, color: '#666' }}>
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
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#444', fontFamily: 'system-ui, sans-serif' }}>
            Generative Whiteboard
          </span>
        </div>
        
        <div onPointerDown={(e) => e.stopPropagation()} style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
          <button 
            onClick={() => setIsFullscreen(!isFullscreen)}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#666'
            }}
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
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#666'
            }}
          >
            <IoMdClose size={16} />
          </button>
        </div>
      </div>

      {/* Content Area */}
      <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', padding: '12px', gap: '8px' }}>
        {imageUrl ? (
          <div style={{ 
            flex: 1, 
            backgroundImage: `url(${imageUrl})`,
            backgroundSize: 'contain',
            backgroundPosition: 'center',
            backgroundRepeat: 'no-repeat',
            borderRadius: '4px',
            animation: 'fadeIn 0.8s ease'
          }} />
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {/* Loading spinner */}
            <div style={{ 
              width: '30px', height: '30px', 
              border: '3px solid #f3f3f3', 
              borderTop: '3px solid #3498db', 
              borderRadius: '50%', 
              animation: 'spin 1s linear infinite' 
            }} />
          </div>
        )}
        
        {captionText && (
          <div style={{
            fontSize: '12px',
            color: '#333',
            fontFamily: 'system-ui, sans-serif',
            textAlign: 'center',
            maxHeight: '40px',
            overflowY: 'auto'
          }}>
            {captionText}
          </div>
        )}
      </div>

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
            color: '#999'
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
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
