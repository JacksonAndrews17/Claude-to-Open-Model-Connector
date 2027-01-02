  const LEVELS = ['ask_every', 'ask_per_job', 'ask_if_flagged', 'auto', 'bypass'];
  const LEVEL_NAME = {
    ask_every: 'Read every answer', ask_per_job: 'Read each job once, as one list', ask_if_flagged: 'Ask me only when something looks private',
    auto: 'Don\u2019t ask me', bypass: 'Protection paused', open: 'Open folder, nothing held'
  };
  // What a folder's row says. It has to be true at a glance.
  const LEVEL_ROW = {
    ask_every: 'You read every answer', ask_per_job: 'You read each job once', ask_if_flagged: 'Asks when something looks private',
    auto: 'Doesn\u2019t ask you', bypass: 'Protection is paused', open: 'Open: Claude gets everything'
  };
  const LEVEL_TAG = { ask_every: 'Good to start with' };
  /** Choices that count for everything, such as whether scans always wait. */
  const limit = (name) => (state && state.limits ? state.limits[name] : '');
  const scansWait = () => limit('scans') !== 'level';
  const LEVEL_TRUTH = {
    ask_every: 'Nothing goes to Claude until you send it. Halfdoor hides private details first but misses some, so you are the real check.',
    ask_per_job: 'Answers wait until the job is done. Then you read them together and send them with one press.',
    ask_if_flagged: 'Answers that look fine go straight to Claude. Halfdoor can miss things, so a private detail may go without you seeing it.',
    get auto() { return 'Every answer goes straight to Claude, with the details Halfdoor finds hidden. What it misses goes too. Only ' + (scansWait() ? 'scans and ' : '') + 'very long answers' + (limit('unfinished') === 'level' ? '' : ', and ones a check could not finish,') + ' wait for you.'; },
    get bypass() { return 'Nothing is hidden or checked until the time you choose. ' + (scansWait() ? 'Only answers from scans wait for you. ' : '') + 'Use it only with invented files.'; }
  };
  const STOPS_CHECKING = {
    ask_per_job: 'You will no longer see answers one at a time as they arrive. You read them together at the end, and one button can send them all.',
    ask_if_flagged: 'Answers that look fine will go to Claude without you reading them. The checks miss things.',
    auto: 'You will no longer read anything first, even answers with warnings. Only the automatic hiding stands between your files and Claude, and it misses things.',
    get bypass() { return 'Nothing will be hidden, checked or held. Claude receives full answers until the time runs out. ' + (scansWait() ? 'Only answers from scans still wait for you. ' : '') + 'Use this only with invented files.'; }
  };
  const OPEN_WARNING = 'Claude will receive real file names and full answers from this folder. Nothing will be hidden or held for you.';
  const REASONS = {
    private_detail: 'Private details were found and hidden',
    free_text: 'Has free writing where a short answer was expected',
    left_visible: 'Has a kind of detail you chose not to hide',
    checker_failed: 'A second check says the file does not support this answer',
    scanned: 'Read from a scan or picture. Letters can be misread, so a name may be spelled wrong and not hidden',
    repeats_wish: 'Repeats one of your preferences for how answers are written, which Claude should not learn',
    too_long: 'Longer than the size limit',
    check_incomplete: 'One of the checks for private details did not finish, so more may be left than usual. Read this one with extra care'
  };

  const FAILED = {
    bad_format: 'the model did not answer in the right format', unreadable_file: 'the file could not be read', unsupported_type: 'this type of file is not supported',
    too_large: 'too long for this model', model_timeout: 'the model took too long', model_error: 'the model app reported an error', path_blocked: 'the file is not allowed',
    sign_in_needed: 'the mailbox needs you to sign in again', mail_unavailable: 'the mail service did not answer'
  };

  const GROUP_NAME = {
    people: 'Names of people', organisations: 'Names of companies and organizations', contact: 'Addresses, emails, phone numbers and links',
    numbers: 'Account, ID and reference numbers, and dates of birth', health: 'Health details', dates: 'Dates', amounts: 'Amounts of money'
  };
  const GROUP_NOTE = { people: ' (showing these can also show some company names)' };
  const GROUP_SHORT = { people: 'people', organisations: 'organizations', contact: 'contact details', numbers: 'numbers', health: 'health', dates: 'dates', amounts: 'amounts' };
  /** What Claude gets from a job on all files of a folder, the strictest first: the choice, and what it means. */
  const FOLLOW = {
    nothing: ['Nothing', 'You start the job and keep the results. Claude isn\u2019t told how it goes.'],
    progress: ['How far it is', 'Claude can start the job and sees how many files are done. You keep the results.'],
    answers: ['The answers', 'Claude can start the job and gets the answers, checked the way you chose for this folder.'],
    doubts: ['The answers, and which ones look doubtful', 'Claude can also have those done again.']
  };
  const FOLLOW_WARNING = {
    progress: 'Claude writes the steps, so it could write one that fails on certain files. The count alone could then tell it something about them.',
    answers: 'Answers from every file can then reach Claude, and not only from a trial of a few. How many of them you read first depends on your choice for this folder.',
    doubts: 'Answers from every file can then reach Claude. It also writes the checks, so each doubt it hears about is a yes or no to a question it chose about that file.'
  };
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
