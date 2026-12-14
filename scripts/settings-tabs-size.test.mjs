import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const settings = readFileSync('src/app/settings/page.tsx', 'utf8');

// Root must take the full available width; mx-auto alone shrink-wraps to the
// active tab's intrinsic content width in the flex-column app shell.
assert(settings.includes('className="w-full min-w-0 min-h-[calc(100vh-56px)]'));
assert(settings.includes('w-full min-w-0 h-[680px] md:h-[720px]'));
assert(settings.includes('flex-1 min-w-0 min-h-0 w-full p-4 sm:p-6 overflow-y-auto'));

// All six settings tabs share one fixed button height.
assert.equal((settings.match(/w-full h-\[42px\] shrink-0 text-left px-3\.5 py-2\.5/g) || []).length, 6);

// RBAC table scrolls inside its card instead of widening the whole page.
assert(settings.includes('w-full min-w-0 max-w-full overflow-x-auto'));
assert(settings.includes('w-full min-w-[560px] text-left text-xs'));

console.log('settings-tabs-size: ok');
