import React from 'react';

// Panier tressé qui se remplit de vivres (plantain, igname, manioc, mangue, tomate).
// Les animations vivent dans styles/motion.css (classes pv-*). Sans animation
// (prefers-reduced-motion), le panier s'affiche simplement plein.
// variant="once" : les vivres tombent une fois (accueil) — "loop" : cycle continu (chargement).
function PanierVivrier({ variant = 'once', size = 120, className = '', label }) {
  return (
    <svg
      className={`pv pv--${variant} ${className}`.trim()}
      viewBox="0 0 120 100"
      width={size}
      height={size * (100 / 120)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {/* Anse */}
      <path className="pv-handle" d="M28 60 C28 8 92 8 92 60" fill="none" stroke="#6b4423" strokeWidth="5" strokeLinecap="round" />

      <g className="pv-contents">
        {/* Manioc */}
        <g className="pv-item pv-item--1">
          <path d="M44 30 C50 28 58 44 56 62 L50 62 C46 52 42 40 44 30Z" fill="#c9a36a" stroke="#8a6a3a" strokeWidth="1.5" />
        </g>
        {/* Igname */}
        <g className="pv-item pv-item--2">
          <ellipse cx="64" cy="48" rx="9" ry="16" transform="rotate(18 64 48)" fill="#7a5230" stroke="#4f3320" strokeWidth="1.5" />
        </g>
        {/* Plantain */}
        <g className="pv-item pv-item--3">
          <path d="M26 44 C30 30 46 34 54 50 C44 44 34 46 30 56 Z" fill="#e8c23a" stroke="#a88a14" strokeWidth="1.5" strokeLinejoin="round" />
        </g>
        {/* Mangue */}
        <g className="pv-item pv-item--4">
          <ellipse cx="80" cy="42" rx="11" ry="13" transform="rotate(-20 80 42)" fill="#f08a24" stroke="#b5600f" strokeWidth="1.5" />
          <path d="M80 30 C84 26 88 27 90 28 C86 31 83 32 80 30Z" fill="#4f8a3a" />
        </g>
        {/* Tomate */}
        <g className="pv-item pv-item--5">
          <circle cx="92" cy="54" r="9" fill="#c8402f" stroke="#8e2a1d" strokeWidth="1.5" />
          <path d="M87 47 L92 51 L97 47 L93 52 L92 56 L91 52Z" fill="#3f7a2c" />
        </g>
      </g>

      {/* Corps du panier (devant les vivres : ils « entrent » dedans) */}
      <g className="pv-basket">
        <path d="M14 58 H106 L98 94 Q97 97 94 97 H26 Q23 97 22 94 Z" fill="#a8743a" stroke="#6b4423" strokeWidth="2" strokeLinejoin="round" />
        <g stroke="#6b4423" strokeWidth="1.4" strokeLinecap="round" opacity="0.75">
          <path d="M18 70 H102" />
          <path d="M20 82 H100" />
          <path d="M34 60 L30 96" />
          <path d="M50 60 L48 96" />
          <path d="M70 60 L72 96" />
          <path d="M86 60 L90 96" />
        </g>
        <rect x="11" y="54" width="98" height="8" rx="4" fill="#8a5a2b" stroke="#6b4423" strokeWidth="2" />
      </g>
    </svg>
  );
}

export default PanierVivrier;
