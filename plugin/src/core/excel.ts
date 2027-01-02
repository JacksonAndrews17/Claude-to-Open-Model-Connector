/** Excel files. Only used inside the locked-down process. */
import { unzip } from './office.ts';
import { workbook } from './sheets.ts';

export const xlsx = (bytes: Buffer): string => workbook(unzip(bytes));
