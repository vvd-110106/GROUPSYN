import { useId } from 'react';

export type SyncySize = 'xs' | 'sm' | 'md' | 'lg';
export type SyncyMood = 'idle' | 'happy' | 'waving' | 'thinking';

const SIZE_PX: Record<SyncySize, number> = {
  xs: 28,
  sm: 40,
  md: 56,
  lg: 76,
};

/**
 * Nhân vật robot trợ lý thương hiệu Syncy AI phong cách 2.5D/3D bo tròn,
 * sử dụng bảng màu trắng ngọc trai kết hợp Indigo & Violet của GROUPSYNC.
 */
export function SyncyMascot({
  size = 'md',
  mood = 'idle',
  animate = true,
  className = '',
}: {
  size?: SyncySize;
  mood?: SyncyMood;
  animate?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const px = SIZE_PX[size];

  const bodyGrad = `syncy-body-${uid}`;
  const accentGrad = `syncy-accent-${uid}`;
  const visorGrad = `syncy-visor-${uid}`;
  const eyeGrad = `syncy-eye-${uid}`;
  const auraGrad = `syncy-aura-${uid}`;

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center select-none ${
        animate ? 'syncy-float' : ''
      } ${className}`}
      style={{ width: px, height: px }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 120 120"
        width={px}
        height={px}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible drop-shadow-[0_6px_14px_rgba(79,70,229,0.22)]"
      >
        <defs>
          <radialGradient id={auraGrad} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#7C3AED" stopOpacity="0.34" />
            <stop offset="60%" stopColor="#4F46E5" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#4F46E5" stopOpacity="0" />
          </radialGradient>

          <radialGradient id={bodyGrad} cx="36%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="68%" stopColor="#EEF2FF" />
            <stop offset="100%" stopColor="#C7D2FE" />
          </radialGradient>

          <linearGradient id={accentGrad} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#4F46E5" />
            <stop offset="100%" stopColor="#7C3AED" />
          </linearGradient>

          <linearGradient id={visorGrad} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#1E1B4B" />
            <stop offset="55%" stopColor="#0F172A" />
            <stop offset="100%" stopColor="#312E81" />
          </linearGradient>

          <linearGradient id={eyeGrad} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#A5F3FC" />
            <stop offset="100%" stopColor="#6366F1" />
          </linearGradient>
        </defs>

        {/* Hào quang nhẹ phía sau */}
        <circle
          cx="60"
          cy="64"
          r="50"
          fill={`url(#${auraGrad})`}
          className={animate ? 'syncy-glow' : ''}
        />

        {/* Bóng đổ mặt đất */}
        <ellipse cx="60" cy="111" rx="28" ry="5" fill="#0F172A" fillOpacity="0.14" />

        {/* Ăng-ten ngôi sao AI */}
        <path
          d="M60 22V13"
          stroke={`url(#${accentGrad})`}
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="60" cy="11" r="6" fill={`url(#${accentGrad})`} />
        <circle cx="58.2" cy="9.2" r="2" fill="#FFFFFF" fillOpacity="0.8" />

        {/* Tai nghe tròn hai bên */}
        <rect x="14" y="45" width="12" height="24" rx="6" fill={`url(#${accentGrad})`} />
        <rect x="94" y="45" width="12" height="24" rx="6" fill={`url(#${accentGrad})`} />
        <rect x="17" y="50" width="4" height="14" rx="2" fill="#C4B5FD" />
        <rect x="99" y="50" width="4" height="14" rx="2" fill="#C4B5FD" />

        {/* Thân tròn nhỏ gọn phía dưới */}
        <rect
          x="33"
          y="78"
          width="54"
          height="26"
          rx="13"
          fill={`url(#${bodyGrad})`}
          stroke="#C7D2FE"
          strokeWidth="1.5"
        />
        {/* Huy hiệu trung tâm ngực */}
        <circle cx="60" cy="92" r="6.5" fill={`url(#${accentGrad})`} />
        <path
          d="M60 88.2L61.2 90.8L63.8 92L61.2 93.2L60 95.8L58.8 93.2L56.2 92L58.8 90.8L60 88.2Z"
          fill="#FFFFFF"
        />

        {/* Tay trái */}
        <rect
          x="21"
          y="80"
          width="11"
          height="19"
          rx="5.5"
          transform="rotate(14 26 84)"
          fill={`url(#${bodyGrad})`}
          stroke="#C7D2FE"
          strokeWidth="1.5"
        />

        {/* Tay phải (vẫy khi mood === 'waving') */}
        <g className={animate && mood === 'waving' ? 'syncy-wave' : ''}>
          <rect
            x="88"
            y={mood === 'waving' ? '69' : '80'}
            width="11"
            height="19"
            rx="5.5"
            transform={mood === 'waving' ? 'rotate(-32 93 78)' : 'rotate(-14 93 84)'}
            fill={`url(#${bodyGrad})`}
            stroke="#C7D2FE"
            strokeWidth="1.5"
          />
        </g>

        {/* Đầu robot bo tròn 2.5D */}
        <rect
          x="20"
          y="22"
          width="80"
          height="62"
          rx="30"
          fill={`url(#${bodyGrad})`}
          stroke="#C7D2FE"
          strokeWidth="1.75"
        />
        {/* Điểm sáng khối 3D trên trán */}
        <ellipse
          cx="46"
          cy="29"
          rx="18"
          ry="4.5"
          fill="#FFFFFF"
          fillOpacity="0.85"
        />

        {/* Mặt kính đen bóng */}
        <rect x="29" y="34" width="62" height="40" rx="19" fill={`url(#${visorGrad})`} />
        {/* Phản chiếu kính */}
        <path
          d="M36 41C42 36.5 52 36 62 36.5"
          stroke="#FFFFFF"
          strokeOpacity="0.24"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {/* Má hồng nhẹ */}
        <ellipse cx="38" cy="60" rx="4.2" ry="2.4" fill="#F472B6" fillOpacity="0.38" />
        <ellipse cx="82" cy="60" rx="4.2" ry="2.4" fill="#F472B6" fillOpacity="0.38" />

        {/* Đôi mắt biểu cảm + chớp mắt */}
        <g className={animate ? 'syncy-blink' : ''}>
          {mood === 'happy' ? (
            <>
              <path
                d="M40 53C42 48.5 47 48.5 49 53"
                stroke="#A5F3FC"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <path
                d="M71 53C73 48.5 78 48.5 80 53"
                stroke="#A5F3FC"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            </>
          ) : mood === 'thinking' ? (
            <>
              <ellipse cx="45" cy="51" rx="5.5" ry="6.5" fill={`url(#${eyeGrad})`} />
              <circle cx="46.5" cy="49" r="2" fill="#FFFFFF" />
              <path
                d="M69 51H80"
                stroke="#A5F3FC"
                strokeWidth="3.4"
                strokeLinecap="round"
              />
            </>
          ) : (
            <>
              <ellipse cx="45" cy="51.5" rx="5.6" ry="7" fill={`url(#${eyeGrad})`} />
              <circle cx="43.5" cy="49" r="2.1" fill="#FFFFFF" />
              <circle cx="47" cy="54" r="1" fill="#FFFFFF" fillOpacity="0.7" />

              <ellipse cx="75" cy="51.5" rx="5.6" ry="7" fill={`url(#${eyeGrad})`} />
              <circle cx="73.5" cy="49" r="2.1" fill="#FFFFFF" />
              <circle cx="77" cy="54" r="1" fill="#FFFFFF" fillOpacity="0.7" />
            </>
          )}
        </g>

        {/* Miệng cười thân thiện */}
        {mood === 'thinking' ? (
          <circle cx="60" cy="63" r="2.5" fill="#A5F3FC" fillOpacity="0.85" />
        ) : (
          <path
            d="M53.5 61.5C56 64.8 64 64.8 66.5 61.5"
            stroke="#A5F3FC"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        )}
      </svg>
    </span>
  );
}
