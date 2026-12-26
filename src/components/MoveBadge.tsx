import React from 'react';
import { MoveGrade } from '../game/analysis';

interface MoveBadgeProps {
  grade: MoveGrade;
  size?: number;
  className?: string;
  glow?: boolean;
}

/**
 * Custom geometric Splitline SVG emblems for the 9 move grades:
 * Quadrilliant -> Best -> Tricky -> Great -> Optimal -> Sharp -> Solid -> Slip -> Blunder
 */
export const MoveBadge: React.FC<MoveBadgeProps> = ({
  grade,
  size = 24,
  className = '',
  glow = false,
}) => {
  const isQuad = grade === 'quadrilliant';
  const ringClass = isQuad && glow ? 'rr-phantom-glow rounded-full' : '';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 select-none ${ringClass} ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full block"
      >
        {grade === 'quadrilliant' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#111111" stroke="#F59E0B" strokeWidth="2.2" />
            <circle
              cx="20"
              cy="20"
              r="14.2"
              stroke="#FCD34D"
              strokeWidth="0.9"
              strokeDasharray="2.5 2.5"
              opacity="0.72"
            />
            {/* 8-point astral mastery crest */}
            <path
              d="M20 5.5L23.2 14.8L32.8 12.2L26.2 20L32.8 27.8L23.2 25.2L20 34.5L16.8 25.2L7.2 27.8L13.8 20L7.2 12.2L16.8 14.8Z"
              fill="#FDE68A"
              stroke="#F59E0B"
              strokeWidth="0.8"
              strokeLinejoin="round"
            />
            <path d="M20 12.5L23 20L20 27.5L17 20Z" fill="#111111" />
            <circle cx="20" cy="20" r="2.2" fill="#FEF3C7" />
          </>
        )}

        {grade === 'best' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#0D9488" stroke="#FFFFFF" strokeWidth="2" />
            {/* Crisp peak 4-point starburst diamond + orbital pips */}
            <path
              d="M20 6L23.6 16.4L34 20L23.6 23.6L20 34L16.4 23.6L6 20L16.4 16.4Z"
              fill="#FFFFFF"
            />
            <path d="M20 13.5L22.5 20L20 26.5L17.5 20Z" fill="#0D9488" />
            <circle cx="20" cy="20" r="2" fill="#CCFBF1" />
            <circle cx="11.5" cy="11.5" r="1.4" fill="#CCFBF1" />
            <circle cx="28.5" cy="28.5" r="1.4" fill="#CCFBF1" />
          </>
        )}

        {grade === 'tricky' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#7E22CE" stroke="#FFFFFF" strokeWidth="2" />
            {/* Sharp S-switchback feint arrow */}
            <path
              d="M10 25.5C13.5 25.5 14 14.5 19.5 14.5C23 14.5 23.5 22 27.5 22H29.5"
              stroke="#FFFFFF"
              strokeWidth="3.1"
              strokeLinecap="round"
            />
            <path
              d="M25.5 17L31 22L25.5 27"
              stroke="#FFFFFF"
              strokeWidth="3.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="11" cy="14" r="2" fill="#E9D5FF" />
          </>
        )}

        {grade === 'great' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#4338CA" stroke="#FFFFFF" strokeWidth="2" />
            {/* Elevated double-chevron crown diamond */}
            <path
              d="M20 8L28.5 20L20 32L11.5 20Z"
              fill="#FFFFFF"
            />
            <path
              d="M20 13.5L24.5 20L20 26.5L15.5 20Z"
              fill="#4338CA"
            />
            <circle cx="20" cy="20" r="2.2" fill="#E0E7FF" />
          </>
        )}

        {grade === 'optimal' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#0284C7" stroke="#FFFFFF" strokeWidth="2" />
            {/* Precision engine-vector compass reticle */}
            <circle cx="20" cy="20" r="9.5" stroke="#FFFFFF" strokeWidth="2.3" />
            <circle cx="20" cy="20" r="3.4" fill="#FFFFFF" />
            <path
              d="M20 6.5V10.5M20 29.5V33.5M6.5 20H10.5M29.5 20H33.5"
              stroke="#BAE6FD"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </>
        )}

        {grade === 'sharp' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#059669" stroke="#FFFFFF" strokeWidth="2" />
            {/* Crisp angled lightning-blade slash */}
            <path
              d="M22.2 7.5L11.8 21.8H19.4L17.4 32.5L28.2 18.2H20.6L22.2 7.5Z"
              fill="#FFFFFF"
              stroke="#A7F3D0"
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
          </>
        )}

        {grade === 'solid' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#15803D" stroke="#FFFFFF" strokeWidth="2" />
            {/* Clean balanced shield check ring */}
            <path
              d="M12.5 20.5L17.8 25.8L28 14.5"
              stroke="#FFFFFF"
              strokeWidth="3.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {grade === 'slip' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#B45309" stroke="#FFFFFF" strokeWidth="2" />
            {/* Crisp angled warning exclamation */}
            <path
              d="M20 9.5L22.2 21.8H17.8L20 9.5Z"
              fill="#FFFFFF"
              stroke="#FFFFFF"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <circle cx="20" cy="28" r="2.7" fill="#FFFFFF" />
          </>
        )}

        {grade === 'blunder' && (
          <>
            <circle cx="20" cy="20" r="19" fill="#DC2626" stroke="#FFFFFF" strokeWidth="2" />
            {/* Bold fractured impact cross */}
            <path
              d="M13 13L27 27M27 13L13 27"
              stroke="#FFFFFF"
              strokeWidth="3.6"
              strokeLinecap="round"
            />
            <circle cx="20" cy="20" r="2" fill="#FECACA" />
          </>
        )}
      </svg>
    </span>
  );
};
