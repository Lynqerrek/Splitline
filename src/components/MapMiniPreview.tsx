import React from 'react';
import { MAP_HEIGHT, MAP_WIDTH, ProceduralMap } from '../game/maps';

interface MapMiniPreviewProps {
  map: ProceduralMap | null;
  className?: string;
}

export function MapMiniPreview({ map, className = '' }: MapMiniPreviewProps) {
  return (
    <svg
      viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
      className={`bg-white border-[1.5px] border-[#111111] shrink-0 ${className}`}
      aria-label={map ? `${map.name} layout preview` : 'Open arena layout preview'}
      role="img"
    >
      {map ? (
        <>
          {map.walls.map((w, i) => (
            <rect
              key={`w-${i}`}
              x={w.x}
              y={w.y}
              width={w.w}
              height={w.h}
              fill="#DFDFDA"
              stroke="#111111"
              strokeWidth={14}
            />
          ))}
          {map.triangles.map((t, i) => (
            <polygon
              key={`t-${i}`}
              points={`${t.ax},${t.ay} ${t.bx},${t.by} ${t.cx},${t.cy}`}
              fill="#DFDFDA"
              stroke="#111111"
              strokeWidth={14}
              strokeLinejoin="miter"
            />
          ))}
          <circle cx={map.spawnX} cy={map.spawnY} r={24} fill="#111111" />
        </>
      ) : (
        <circle cx={MAP_WIDTH / 2} cy={MAP_HEIGHT / 2} r={24} fill="#111111" />
      )}
    </svg>
  );
}
