import React from 'react';
import { AssistantState } from '../../services/chat/types';
import './SolarSystemMark.css';

export interface SolarSystemMarkProps {
  size?: number | 'sm' | 'md' | 'lg' | 'xl';
  state?: AssistantState;
  showGlow?: boolean;
  className?: string;
}

export const SolarSystemMark: React.FC<SolarSystemMarkProps> = ({
  size = 'md',
  state = 'idle',
  showGlow = true,
  className = '',
}) => {
  // Map preset sizes to pixel values
  const pixelSize = typeof size === 'number' ? size : {
    sm: 28,
    md: 48,
    lg: 88,
    xl: 180,
  }[size];

  return (
    <div
      className={`solar-system-wrapper state-${state} ${showGlow ? 'with-glow' : ''} ${className}`}
      style={{ width: pixelSize, height: pixelSize }}
    >
      {showGlow && <div className="solar-backdrop-corona" />}
      <svg
        viewBox="0 0 200 200"
        className="solar-system-svg"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Sun Gradient - Radiant Core */}
          <radialGradient id="sunGradient" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="35%" stopColor="#38bdf8" />
            <stop offset="70%" stopColor="#00d8f6" />
            <stop offset="100%" stopColor="#0369a1" stopOpacity="0.8" />
          </radialGradient>

          {/* Thinking Sun Gradient */}
          <radialGradient id="sunGradientThinking" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="40%" stopColor="#c084fc" />
            <stop offset="80%" stopColor="#7e22ce" />
            <stop offset="100%" stopColor="#3b0764" stopOpacity="0.9" />
          </radialGradient>

          {/* Responding Sun Gradient */}
          <radialGradient id="sunGradientResponding" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="30%" stopColor="#67e8f9" />
            <stop offset="70%" stopColor="#0284c7" />
            <stop offset="100%" stopColor="#00f0ff" />
          </radialGradient>

          {/* Planet Gradients */}
          <radialGradient id="planetCyan" cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#e0f2fe" />
            <stop offset="60%" stopColor="#00f0ff" />
            <stop offset="100%" stopColor="#0369a1" />
          </radialGradient>

          <radialGradient id="planetGold" cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#fef3c7" />
            <stop offset="55%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </radialGradient>

          <radialGradient id="planetPurple" cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#f3e8ff" />
            <stop offset="60%" stopColor="#a855f7" />
            <stop offset="100%" stopColor="#581c87" />
          </radialGradient>

          <radialGradient id="planetAzure" cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="60%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#1d4ed8" />
          </radialGradient>

          {/* Glow Filters */}
          <filter id="solarGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* Orbit 1: Inner (Tilted -18deg) */}
        <g className="orbit-group orbit-1">
          <ellipse
            cx="100"
            cy="100"
            rx="42"
            ry="26"
            className="orbit-path"
            transform="rotate(-18 100 100)"
          />
          {/* Planet 1 - Swift Cyan Node */}
          <g className="planet-runner runner-1">
            <g transform="translate(100, 100) rotate(-18) translate(42, 0)">
              <circle r="3.8" fill="url(#planetCyan)" filter="url(#solarGlow)" />
            </g>
          </g>
        </g>

        {/* Orbit 2: Middle-Inner (Tilted 24deg) */}
        <g className="orbit-group orbit-2">
          <ellipse
            cx="100"
            cy="100"
            rx="64"
            ry="38"
            className="orbit-path"
            transform="rotate(24 100 100)"
          />
          {/* Planet 2 - Electric Azure */}
          <g className="planet-runner runner-2">
            <g transform="translate(100, 100) rotate(24) translate(-64, 0)">
              <circle r="4.5" fill="url(#planetAzure)" filter="url(#solarGlow)" />
            </g>
          </g>
        </g>

        {/* Orbit 3: Middle-Outer with Ringed Planet (Tilted -35deg) */}
        <g className="orbit-group orbit-3">
          <ellipse
            cx="100"
            cy="100"
            rx="82"
            ry="48"
            className="orbit-path"
            transform="rotate(-35 100 100)"
          />
          {/* Planet 3 - Ringed Gold Planet */}
          <g className="planet-runner runner-3">
            <g transform="translate(100, 100) rotate(-35) translate(82, 0)">
              {/* Planetary Ring */}
              <ellipse
                cx="0"
                cy="0"
                rx="8"
                ry="3"
                stroke="rgba(245, 158, 11, 0.7)"
                strokeWidth="1.2"
                fill="none"
                transform="rotate(-20)"
              />
              <circle r="4.8" fill="url(#planetGold)" filter="url(#solarGlow)" />
            </g>
          </g>
        </g>

        {/* Orbit 4: Outer Deep Orbit (Tilted 55deg) */}
        <g className="orbit-group orbit-4">
          <ellipse
            cx="100"
            cy="100"
            rx="94"
            ry="55"
            className="orbit-path orbit-outer"
            transform="rotate(55 100 100)"
          />
          {/* Planet 4 - Amethyst/Violet Outer Body */}
          <g className="planet-runner runner-4">
            <g transform="translate(100, 100) rotate(55) translate(-94, 0)">
              <circle r="4" fill="url(#planetPurple)" filter="url(#solarGlow)" />
            </g>
          </g>
        </g>

        {/* Central Sun / Star Core */}
        <g className="central-sun">
          {/* Outer Sun Corona Pulse */}
          <circle
            cx="100"
            cy="100"
            r="20"
            className="sun-corona"
            fill={
              state === 'thinking'
                ? 'rgba(168, 85, 247, 0.35)'
                : 'rgba(0, 240, 255, 0.35)'
            }
          />
          {/* Main Sun Sphere */}
          <circle
            cx="100"
            cy="100"
            r="14"
            fill={
              state === 'thinking'
                ? 'url(#sunGradientThinking)'
                : state === 'responding'
                ? 'url(#sunGradientResponding)'
                : 'url(#sunGradient)'
            }
            filter="url(#solarGlow)"
          />
          {/* High-intensity White Hotspot */}
          <circle cx="98" cy="98" r="4.5" fill="#ffffff" opacity="0.9" />
        </g>
      </svg>
    </div>
  );
};
