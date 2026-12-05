import type { QuickPickOption } from '../../components/common/QuickPickModal';

export type HelpActionId =
  | 'help.welcome'
  | 'help.playground'
  | 'help.openWalkthrough'
  | 'help.provideFeedback'
  | 'help.downloadDiagnostics'
  | 'help.viewLicense'
  | 'help.toggleDevTools'
  | 'help.openProcessExplorer'
  | 'help.checkForUpdates'
  | 'help.about';

export interface HelpActionSpec {
  actionId: HelpActionId;
  label: string;
  shortcut?: string;
  macShortcut?: string;
}

export const HELP_ACTION_SPECS: Record<HelpActionId, HelpActionSpec> = {
  'help.welcome': { actionId: 'help.welcome', label: 'Welcome' },
  'help.playground': { actionId: 'help.playground', label: 'Editor Playground' },
  'help.openWalkthrough': { actionId: 'help.openWalkthrough', label: 'Open Walkthrough...' },
  'help.provideFeedback': { actionId: 'help.provideFeedback', label: 'Provide Feedback' },
  'help.downloadDiagnostics': { actionId: 'help.downloadDiagnostics', label: 'Download Diagnostics' },
  'help.viewLicense': { actionId: 'help.viewLicense', label: 'View License' },
  'help.toggleDevTools': {
    actionId: 'help.toggleDevTools',
    label: 'Toggle Developer Tools',
    shortcut: 'Ctrl+Shift+I',
    macShortcut: 'Option+Cmd+I',
  },
  'help.openProcessExplorer': { actionId: 'help.openProcessExplorer', label: 'Open Process Explorer' },
  'help.checkForUpdates': { actionId: 'help.checkForUpdates', label: 'Check for Updates...' },
  'help.about': { actionId: 'help.about', label: 'About' },
};

export const ORDERED_HELP_ACTION_SPECS: HelpActionSpec[] = Object.values(HELP_ACTION_SPECS);

export const WALKTHROUGH_CATALOG = [
  {
    id: 'get-started',
    title: 'Get Started with FORGEMIND',
    description: 'Set up your workspace, open files, and customize your IDE layout.',
    steps: [
      { id: 'gs-open-folder', title: 'Open a project folder', detail: 'Use File > Open Folder (Ctrl+K Ctrl+O) to browse code on disk.', actionId: 'file.openFolder' },
      { id: 'gs-command-palette', title: 'Explore the Command Palette', detail: 'Press Ctrl+Shift+P or F1 to search every command.', actionId: 'view.commandPalette' },
      { id: 'gs-terminal', title: 'Launch an integrated terminal', detail: 'Open a live shell or split pane in the bottom panel (Ctrl+Shift+`).', actionId: 'terminal.new' },
    ],
  },
  {
    id: 'fundamentals',
    title: 'Learn the Fundamentals',
    description: 'Master multi-cursor editing, quick open, navigation history, and debugging.',
    steps: [
      { id: 'fn-quick-open', title: 'Jump directly to files with Quick Open', detail: 'Press Ctrl+P and type a file name or file:line.', actionId: 'go.toFile' },
      { id: 'fn-playground', title: 'Try the Interactive Editor Playground', detail: 'Practice multi-cursor, Emmet, and line transforms.', actionId: 'help.playground' },
      { id: 'fn-breakpoints', title: 'Debug Node or Python code', detail: 'Set a breakpoint with F9 and start debugging with F5.', actionId: 'run.toggleBreakpoint' },
    ],
  },
  {
    id: 'gemini-assistant',
    title: 'Use the Gemini Assistant',
    description: 'Connect your provider and run multi-step agent edits safely in the IDE.',
    steps: [
      { id: 'ai-open-panel', title: 'Open the AI Assistant Sidebar', detail: 'Press Ctrl+Shift+A to reveal the FORGEMIND Agent Panel.', actionId: 'view.toggleAssistant' },
      { id: 'ai-settings', title: 'Configure RAM-only provider credentials', detail: 'Open Settings to connect OpenAI / Gemini safely in memory.', actionId: 'view.settings' },
    ],
  },
] as const;

export interface HelpActionDeps {
  openWelcomeTab: () => void;
  openPlaygroundTab: () => void;
  openWalkthrough: (walkthroughId: string) => void;
  showQuickPick: (
    title: string,
    options: QuickPickOption[],
    placeholder?: string
  ) => Promise<QuickPickOption | null>;
  openFeedbackForm: () => void;
  downloadDiagnostics: () => Promise<void>;
  openLicenseTab: () => Promise<void>;
  toggleDevTools: () => Promise<void>;
  openProcessExplorer: () => Promise<void>;
  checkForUpdates: () => Promise<void>;
  openAboutModal: () => void;
}

export async function runHelpAction(
  actionId: HelpActionId,
  deps: HelpActionDeps
): Promise<boolean> {
  switch (actionId) {
    case 'help.welcome':
      deps.openWelcomeTab();
      return true;
    case 'help.playground':
      deps.openPlaygroundTab();
      return true;
    case 'help.openWalkthrough': {
      const picked = await deps.showQuickPick(
        'Open Walkthrough',
        WALKTHROUGH_CATALOG.map((w) => ({
          id: w.id,
          label: w.title,
          description: w.description,
          badge: `${w.steps.length} steps`,
          data: w.id,
        })),
        'Select a walkthrough to open inside Welcome'
      );
      if (!picked?.id) return false;
      deps.openWalkthrough(picked.id);
      return true;
    }
    case 'help.provideFeedback':
      deps.openFeedbackForm();
      return true;
    case 'help.downloadDiagnostics':
      await deps.downloadDiagnostics();
      return true;
    case 'help.viewLicense':
      await deps.openLicenseTab();
      return true;
    case 'help.toggleDevTools':
      await deps.toggleDevTools();
      return true;
    case 'help.openProcessExplorer':
      await deps.openProcessExplorer();
      return true;
    case 'help.checkForUpdates':
      await deps.checkForUpdates();
      return true;
    case 'help.about':
      deps.openAboutModal();
      return true;
  }
}
