import { createContext } from 'react';

import type { CodeSpot } from '@/review/model';

export type OpenLook = (spot: CodeSpot, body?: string) => void;

export const LookContext = createContext<OpenLook | null>(null);
