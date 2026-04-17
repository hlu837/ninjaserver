'use client';

import { createContext, useContext } from 'react';
import { useGradeAVerification } from '../hooks/useGradeAVerification';

const GradeAVerificationContext = createContext(null);

export function GradeAVerificationProvider({ children }) {
  const value = useGradeAVerification();
  return (
    <GradeAVerificationContext.Provider value={value}>
      {children}
    </GradeAVerificationContext.Provider>
  );
}

export function useGradeAVerificationContext() {
  const ctx = useContext(GradeAVerificationContext);
  if (!ctx) {
    throw new Error('useGradeAVerificationContext must be used within GradeAVerificationProvider.');
  }
  return ctx;
}

