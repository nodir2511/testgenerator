import { vi } from 'vitest';
import { OMR_LAYOUTS } from '../src/lib/omr/layouts.generated';

import { foldSuite } from './omrFold.cases';

vi.setConfig({ testTimeout: 60000 });

foldSuite(Object.keys(OMR_LAYOUTS).filter((id) => !id.startsWith('bio')), true);
