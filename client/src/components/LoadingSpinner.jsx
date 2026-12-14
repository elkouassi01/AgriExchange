// src/components/LoadingSpinner.jsx
import React from 'react';
import PanierVivrier from './PanierVivrier';
import './LoadingSpinner.css';

const LoadingSpinner = ({ fullPage = false }) => {
  return (
    <div className={`loading-spinner-container ${fullPage ? 'full-page' : ''}`}>
      <div className="loading-spinner" role="status" aria-label="Chargement">
        <PanierVivrier variant="loop" size={84} />
      </div>
    </div>
  );
};

export default LoadingSpinner;