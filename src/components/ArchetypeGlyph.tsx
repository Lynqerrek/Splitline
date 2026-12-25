import React from 'react';
import { BallArchetype } from '../game/types';

interface ArchetypeGlyphProps {
  archetype: BallArchetype;
  size?: number;
}

export const ArchetypeGlyph = React.memo(function ArchetypeGlyph({
  archetype,
  size = 18,
}: ArchetypeGlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      {archetype === 'standard' && (
        <>
          <circle cx="12" cy="12" r="8.5" fill="#9CA3AF" />
          <circle cx="9.6" cy="9.4" r="2.2" fill="#FFFFFF" opacity="0.55" />
        </>
      )}

      {archetype === 'seeker' && (
        <>
          <circle cx="12" cy="12" r="8.5" fill="#111111" />
          <circle cx="12" cy="12" r="4.6" fill="none" stroke="#FFFFFF" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="2.1" fill="#DC2626" />
        </>
      )}

      {archetype === 'weaver' && (
        <>
          <circle cx="12" cy="12" r="8.5" fill="#111111" />
          <path
            d="M7 12 Q9.5 8 12 12 T17 12"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </>
      )}

      {archetype === 'bouncer' && (
        <>
          <circle cx="12" cy="12" r="6.8" fill="#111111" />
          <circle cx="12" cy="12" r="9.6" fill="none" stroke="#111111" strokeWidth="1.5" />
          <text
            x="12"
            y="14.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="7.5"
            fontFamily="IBM Plex Mono, monospace"
            fontWeight="600"
          >
            2
          </text>
        </>
      )}

      {(archetype === 'splitter' || archetype === 'shard') && (
        <>
          <circle
            cx="12"
            cy="12"
            r={archetype === 'shard' ? 6 : 9}
            fill={archetype === 'shard' ? '#6B7280' : '#111111'}
          />
          {archetype === 'splitter' && (
            <>
              <circle cx="12" cy="8.2" r="1.7" fill="#FFFFFF" />
              <circle cx="8.7" cy="14" r="1.7" fill="#FFFFFF" />
              <circle cx="15.3" cy="14" r="1.7" fill="#FFFFFF" />
            </>
          )}
        </>
      )}

      {archetype === 'sniper' && (
        <>
          <polygon points="21,12 10,6.5 3,12 10,17.5" fill="#111111" />
          <polygon points="21,12 13,8.5 13,15.5" fill="#DC2626" />
        </>
      )}

      {archetype === 'charger' && (
        <>
          <polygon points="12,3 21,12 12,21 3,12" fill="#111111" />
          <circle cx="12" cy="12" r="3.4" fill="none" stroke="#FFFFFF" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="1.5" fill="#DC2626" />
        </>
      )}

      {archetype === 'orbiter' && (
        <>
          <circle cx="12" cy="12" r="7.8" fill="#111111" />
          <path
            d="M7.5 15 A6 6 0 0 1 16.5 9"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="16.5" cy="9" r="1.6" fill="#FFFFFF" />
        </>
      )}

      {archetype === 'mine' && (
        <>
          <circle cx="12" cy="12" r="9.5" fill="none" stroke="#DC2626" strokeWidth="1.5" strokeDasharray="3 2.5" />
          <circle cx="12" cy="12" r="6.5" fill="#111111" />
          <circle cx="12" cy="12" r="2.2" fill="#DC2626" />
        </>
      )}
    </svg>
  );
});
