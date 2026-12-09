import { vi } from 'vitest';
import { OMR_LAYOUTS } from '../src/lib/omr/layouts.generated';

import { coveredSuite } from './omrCovered.cases';

vi.setConfig({ testTimeout: 60000 });

coveredSuite(Object.keys(OMR_LAYOUTS).slice(2, 4));
