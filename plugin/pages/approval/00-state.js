  const LEVELS = ['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto', 'bypass'];
  const LEVEL_NAME = {
    ask_every: 'Ask about every item', ask_per_job: 'Ask once per job', ask_if_flagged: 'Ask only if something is flagged',
    auto: 'Release without asking', bypass: 'Bypass (no protection)', open: 'Open folder (no review)'
  };
  const LEVEL_TRUTH = {
    ask_every: 'Every item waits for you. The computer tries to hide private details first but misses some, so you are the real check.',
    ask_per_job: 'You review a whole job in one list. The same details can be missed, so read every item.',
    ask_if_flagged: 'Only flagged items wait. This trusts the hiding to catch everything, and it won\'t: what it misses goes to Claude unread.',
    auto: 'Nothing waits for you, except answers from scans and very long ones. This trusts the hiding to catch everything, and it won\'t.',
    bypass: 'No protection: nothing is hidden or checked, and only answers from scans are held. Use it only with invented files.'
  };
  const STOPS_CHECKING = {
    ask_per_job: 'Items will no longer be shown one at a time as they arrive. You review them together, and one button can approve them all.',
    ask_if_flagged: 'Items with no flag will go to Claude without you reading them. The checks miss things.',
    auto: 'You will no longer review anything, including items with warnings. Only the automatic hiding stands between your files and Claude, and it misses things.',
    bypass: 'Nothing will be hidden, checked or held. Claude receives full results until the time runs out. Only answers from scans still wait for you. Folder and file names follow the setting below. Use this only with invented files.'
  };
  const OPEN_WARNING = 'Claude will receive real file names and full results from this folder. Nothing will be hidden or held for you.';
  const REASONS = {
    private_detail: 'Private details were found and hidden',
    free_text: 'Has free writing where a short answer was expected',
    left_visible: 'Has a kind of detail you chose not to hide',
    checker_failed: 'A second check says the file does not support this answer',
    scanned: 'Read from a scan or picture. Letters can be misread, so a name may be spelled wrong and not hidden',
    too_long: 'Longer than the size limit',
    check_incomplete: 'A check could not run, so nothing is known about this'
  };

  const FAILED = {
    bad_format: 'the model did not answer in the right format', unreadable_file: 'the file could not be read', unsupported_type: 'this type of file is not supported',
    too_large: 'too long for this model', model_timeout: 'the model took too long', model_error: 'the model app reported an error', path_blocked: 'the file is not allowed',
    sign_in_needed: 'the mailbox needs you to sign in again', mail_unavailable: 'the mail service did not answer'
  };

  const GROUP_NAME = {
    people: 'Names of people', organisations: 'Names of companies and organisations', contact: 'Addresses, emails, phone numbers and links',
    numbers: 'Account, ID and reference numbers, and dates of birth', health: 'Health details', dates: 'Dates', amounts: 'Amounts of money'
  };
  const GROUP_NOTE = { people: ' (showing these can also show some company names)' };
  const GROUP_SHORT = { people: 'people', organisations: 'organisations', contact: 'contact details', numbers: 'numbers', health: 'health', dates: 'dates', amounts: 'amounts' };
  const NAMES_WARNING = 'Names often say who a file is about, so Claude may learn who an answer is about even when names inside the text are hidden. Inside a shown name, only your own words and details with a fixed pattern, such as an email address, are hidden. The local model does not check names.';

  // Secrets stay in these variables only: never storage, cookies or the page.
  let token = null;
  let state = null;
  let connected = true;
  let offset = 0;
  let tab = 'waiting';
  let shiftedAt = 0;
  let first = '';
  let pollTimer = 0;
  let pollSeq = 0;
  let generation = 0;
  let ui = null;
  let uid = 0;
  let lastCount = -1;
  let lastDrafts = -1;
  const cards = new Map();     // item key -> card
  const jobViews = new Map();  // job id -> view
  const folderViews = new Map();
  const draftViews = new Map(); // copy id -> view
  const pending = new Map();   // folder source -> what is being confirmed
  const askViews = new Map();  // ask id -> view
  const leftAlone = new Set();
  const busy = new Set();

  const root = document.getElementById('root');
  const live = document.getElementById('live');
