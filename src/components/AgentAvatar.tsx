import React, { useState } from 'react';
import { findSpecialistAgent, type ChatSpecialistAgent } from '../constants/agents';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'w-5 h-5 text-[9px]',
  sm: 'w-8 h-8 text-[11px]',
  md: 'w-10 h-10 text-xs',
  lg: 'w-11 h-11 text-sm',
};

interface IllustratedPortraitSpec {
  bg: string;
  shirt: string;
  skin: string;
  hair: string;
  glasses?: boolean;
  longHair?: boolean;
}

const SVG_PORTRAIT_SPECS: Record<string, IllustratedPortraitSpec> = {
  'assistencia-social': {
    bg: '#F3EAD8',
    shirt: '#8C5E22',
    skin: '#C88D66',
    hair: '#2E1E17',
    longHair: true,
  },
  'acolhimento-familiar': {
    bg: '#F4E3E9',
    shirt: '#8E3A59',
    skin: '#ECC1A6',
    hair: '#4A2C22',
    longHair: true,
  },
  'conhecimento-cientifico': {
    bg: '#E2E6F2',
    shirt: '#2F4375',
    skin: '#D6A484',
    hair: '#242936',
    glasses: true,
  },
  'rede-servicos': {
    bg: '#E0EFE9',
    shirt: '#17664F',
    skin: '#B77B57',
    hair: '#1E1A18',
    longHair: true,
  },
  'seguranca-protecao': {
    bg: '#ECE5DF',
    shirt: '#5A3A29',
    skin: '#DFB190',
    hair: '#342A25',
  },
};

function IllustratedPortraitSvg({
  agent,
}: {
  agent: ChatSpecialistAgent;
}) {
  const spec = SVG_PORTRAIT_SPECS[agent.id] ?? {
    bg: agent.accentBg,
    shirt: agent.accentFg,
    skin: '#D9A787',
    hair: '#2B2320',
  };

  return (
    <svg
      viewBox="0 0 64 64"
      className="w-full h-full block"
      role="img"
      aria-label={`Retrato ilustrado de ${agent.name}`}
    >
      <rect width="64" height="64" fill={spec.bg} />
      {spec.longHair && (
        <path d="M19 29c0-10 5-17 13-17s13 7 13 17v11H19V29z" fill={spec.hair} />
      )}
      <path d="M12 64c2-11 10-16 20-16s18 5 20 16H12z" fill={spec.shirt} />
      <rect x="27" y="38" width="10" height="10" rx="4" fill={spec.skin} />
      <circle cx="32" cy="27" r="11.5" fill={spec.skin} />
      <path
        d={
          spec.longHair
            ? 'M20.5 25c1-8 6-12.5 11.5-12.5S42.5 17 43.5 25c-3.5-3.5-7-4.5-11.5-4.5S24 21.5 20.5 25z'
            : 'M20.5 24c1-8 5.5-12 11.5-12s10.5 4 11.5 12c-3-3-6.5-4-11.5-4S23.5 21 20.5 24z'
        }
        fill={spec.hair}
      />
      <circle cx="28" cy="27" r="1.3" fill="#231F20" />
      <circle cx="36" cy="27" r="1.3" fill="#231F20" />
      {spec.glasses && (
        <g stroke="#2B3A67" strokeWidth="1.4" fill="none">
          <circle cx="28" cy="27" r="3.4" />
          <circle cx="36" cy="27" r="3.4" />
          <line x1="31.4" y1="27" x2="32.6" y2="27" />
        </g>
      )}
      <path
        d="M28.2 32.2c1.2 1.4 2.5 2 3.8 2s2.6-.6 3.8-2"
        stroke="#784232"
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

interface AgentAvatarProps {
  agentId?: string | null;
  size?: AvatarSize;
  className?: string;
}

export const AgentAvatar: React.FC<AgentAvatarProps> = ({
  agentId,
  size = 'md',
  className = '',
}) => {
  const [imageFailed, setImageFailed] = useState(false);
  const agent = findSpecialistAgent(agentId || 'helena') ?? findSpecialistAgent('helena');
  const dimClass = SIZE_CLASSES[size];

  if (!agent) {
    return (
      <span
        className={`${dimClass} rounded-full shrink-0 inline-flex items-center justify-center font-semibold bg-[#DCE8E2] text-[#0E5B4B] ${className}`}
      >
        AG
      </span>
    );
  }

  return (
    <span
      className={`${dimClass} rounded-full overflow-hidden shrink-0 inline-flex items-center justify-center font-semibold select-none ring-1 ring-black/5 dark:ring-white/10 ${className}`}
      style={{ backgroundColor: agent.accentBg, color: agent.accentFg }}
      title={`${agent.name} · ${agent.specialty}`}
    >
      {agent.avatarUrl && !imageFailed ? (
        <img
          src={agent.avatarUrl}
          alt={agent.name}
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : SVG_PORTRAIT_SPECS[agent.id] ? (
        <IllustratedPortraitSvg agent={agent} />
      ) : (
        <span>{agent.initials}</span>
      )}
    </span>
  );
};
