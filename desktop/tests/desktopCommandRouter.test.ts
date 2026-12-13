import { describe, it, expect } from 'vitest';
import { DesktopCommandRouter } from '../src/services/desktop/desktopCommandRouter';

describe('DesktopCommandRouter (Milestone 5.0)', () => {
  describe('Explicit Application Launch Instructions', () => {
    it('recognizes direct open commands', () => {
      const res = DesktopCommandRouter.parse('Open Spotify.');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('OPEN_APPLICATION');
      expect(res.targetApp).toBe('Spotify');
    });

    it('recognizes launch commands with polite prefixes', () => {
      const res = DesktopCommandRouter.parse('Please launch Visual Studio Code');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('OPEN_APPLICATION');
      expect(res.targetApp).toBe('Visual Studio Code');
    });

    it('recognizes start commands with trailing punctuation and for me', () => {
      const res = DesktopCommandRouter.parse('Start Calculator for me!');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('OPEN_APPLICATION');
      expect(res.targetApp).toBe('Calculator');
    });

    it('recognizes run commands', () => {
      const res = DesktopCommandRouter.parse('Run Notepad');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('OPEN_APPLICATION');
      expect(res.targetApp).toBe('Notepad');
    });

    it('recognizes conversational question requests to open', () => {
      const res = DesktopCommandRouter.parse('Can you open Google Chrome please?');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('OPEN_APPLICATION');
      expect(res.targetApp).toBe('Google Chrome');
    });

    it('recognizes app/application suffix', () => {
      const res = DesktopCommandRouter.parse('Open the Discord application');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('OPEN_APPLICATION');
      expect(res.targetApp).toBe('Discord');
    });
  });

  describe('Rejection of Informational and Explanatory Questions', () => {
    it('rejects "What is Spotify?"', () => {
      const res = DesktopCommandRouter.parse('What is Spotify?');
      expect(res.isCommand).toBe(false);
      expect(res.intent).toBe('NONE');
    });

    it('rejects "How do I open Spotify?"', () => {
      const res = DesktopCommandRouter.parse('How do I open Spotify?');
      expect(res.isCommand).toBe(false);
      expect(res.intent).toBe('NONE');
    });

    it('rejects "Can you explain how Calculator works?"', () => {
      const res = DesktopCommandRouter.parse('Can you explain how Calculator works?');
      expect(res.isCommand).toBe(false);
      expect(res.intent).toBe('NONE');
    });

    it('rejects "Tell me about VS Code"', () => {
      const res = DesktopCommandRouter.parse('Tell me about VS Code');
      expect(res.isCommand).toBe(false);
      expect(res.intent).toBe('NONE');
    });

    it('rejects "Why is Chrome using so much RAM?"', () => {
      const res = DesktopCommandRouter.parse('Why is Chrome using so much RAM?');
      expect(res.isCommand).toBe(false);
      expect(res.intent).toBe('NONE');
    });
  });

  describe('Rejection of Chained Actions', () => {
    it('rejects "Open Spotify and play my favourite song"', () => {
      const res = DesktopCommandRouter.parse('Open Spotify and play my favourite song');
      expect(res.isCommand).toBe(false);
      expect(res.intent).toBe('NONE');
      expect(res.rejectionReason).toContain('Chained actions');
    });

    it('rejects "Launch Chrome then search for recipes"', () => {
      const res = DesktopCommandRouter.parse('Launch Chrome then search for recipes');
      expect(res.isCommand).toBe(false);
      expect(res.intent).toBe('NONE');
      expect(res.rejectionReason).toContain('Chained actions');
    });
  });

  describe('Non-Command Conversational Messages', () => {
    it('ignores general conversation that mentions application names', () => {
      const res1 = DesktopCommandRouter.parse('I really enjoy coding in VS Code.');
      expect(res1.isCommand).toBe(false);

      const res2 = DesktopCommandRouter.parse('Spotify has nice podcasts.');
      expect(res2.isCommand).toBe(false);
    });

    it('identifies vague opening directives as VAGUE_TARGET', () => {
      const res = DesktopCommandRouter.parse('Open it');
      expect(res.intent).toBe('VAGUE_TARGET');
    });

    it('identifies vague closing directives as VAGUE_TARGET', () => {
      const res = DesktopCommandRouter.parse('Close it');
      expect(res.intent).toBe('VAGUE_TARGET');
    });
  });

  describe('Explicit Application Close Instructions (Milestone 5.1)', () => {
    it('recognizes direct close commands', () => {
      const res = DesktopCommandRouter.parse('Close Spotify.');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('CLOSE_APPLICATION');
      expect(res.targetApp).toBe('Spotify');
    });

    it('recognizes close commands with polite prefixes', () => {
      const res = DesktopCommandRouter.parse('Please close Notepad');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('CLOSE_APPLICATION');
      expect(res.targetApp).toBe('Notepad');
    });

    it('recognizes quit commands', () => {
      const res = DesktopCommandRouter.parse('Quit VS Code');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('CLOSE_APPLICATION');
      expect(res.targetApp).toBe('VS Code');
    });

    it('recognizes exit commands', () => {
      const res = DesktopCommandRouter.parse('Exit Calculator');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('CLOSE_APPLICATION');
      expect(res.targetApp).toBe('Calculator');
    });

    it('recognizes conversational polite requests to close', () => {
      const res = DesktopCommandRouter.parse('Can you close Chrome?');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('CLOSE_APPLICATION');
      expect(res.targetApp).toBe('Chrome');
    });

    it('recognizes for me suffix', () => {
      const res = DesktopCommandRouter.parse('Close Spotify for me please');
      expect(res.isCommand).toBe(true);
      expect(res.intent).toBe('CLOSE_APPLICATION');
      expect(res.targetApp).toBe('Spotify');
    });

    it('rejects informational questions about closing', () => {
      const res1 = DesktopCommandRouter.parse('How do I close Spotify?');
      expect(res1.isCommand).toBe(false);
      expect(res1.intent).toBe('NONE');

      const res2 = DesktopCommandRouter.parse('Why did you close Notepad?');
      expect(res2.isCommand).toBe(false);
      expect(res2.intent).toBe('NONE');
    });

    it('rejects chained close-and-open or open-and-close commands', () => {
      const res1 = DesktopCommandRouter.parse('Close Spotify and open YouTube');
      expect(res1.isCommand).toBe(false);
      expect(res1.intent).toBe('NONE');

      const res2 = DesktopCommandRouter.parse('Open Chrome then close Discord');
      expect(res2.isCommand).toBe(false);
      expect(res2.intent).toBe('NONE');
    });
  });

  describe('Milestone 5.2 Hardened Command Interpretation', () => {
    describe('Multiple Application Targets', () => {
      it('recognizes "Close OpenCode and Antigravity"', () => {
        const res = DesktopCommandRouter.parse('Close OpenCode and Antigravity');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('MULTIPLE_TARGETS');
        expect(res.targets).toEqual(['OpenCode', 'Antigravity']);
        expect(res.rejectionReason).toContain('one application at a time');
      });

      it('recognizes "Close Spotify and Chrome"', () => {
        const res = DesktopCommandRouter.parse('Close Spotify and Chrome');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('MULTIPLE_TARGETS');
        expect(res.targets).toEqual(['Spotify', 'Chrome']);
      });

      it('recognizes "Open Notepad and Calculator"', () => {
        const res = DesktopCommandRouter.parse('Open Notepad and Calculator');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('MULTIPLE_TARGETS');
        expect(res.targets).toEqual(['Notepad', 'Calculator']);
      });

      it('recognizes three targets: "Close Chrome, Spotify and Discord"', () => {
        const res = DesktopCommandRouter.parse('Close Chrome, Spotify and Discord');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('MULTIPLE_TARGETS');
        expect(res.targets).toEqual(['Chrome', 'Spotify', 'Discord']);
      });
    });

    describe('Bulk-Operation Requests', () => {
      it('identifies and rejects "Close all apps"', () => {
        const res = DesktopCommandRouter.parse('Close all apps');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('BULK_OPERATION');
        expect(res.rejectionReason).toContain("can't close all applications at once");
      });

      it('identifies and rejects "Close all applications"', () => {
        const res = DesktopCommandRouter.parse('Close all applications');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('BULK_OPERATION');
        expect(res.rejectionReason).toContain("can't close all applications at once");
      });

      it('identifies and rejects "Close everything"', () => {
        const res = DesktopCommandRouter.parse('Close everything');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('BULK_OPERATION');
      });

      it('identifies and rejects "Quit all running applications"', () => {
        const res = DesktopCommandRouter.parse('Quit all running applications');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('BULK_OPERATION');
      });

      it('identifies and rejects "Close all apps except Chrome"', () => {
        const res = DesktopCommandRouter.parse('Close all apps except Chrome');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('BULK_OPERATION');
      });

      it('identifies and rejects "Shut down every application"', () => {
        const res = DesktopCommandRouter.parse('Shut down every application');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('BULK_OPERATION');
      });
    });

    describe('Vague Targets and Pronouns', () => {
      it('identifies "Close both" as vague target', () => {
        const res = DesktopCommandRouter.parse('Close both');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('VAGUE_TARGET');
        expect(res.rejectionReason).toContain('exact name of the application');
      });

      it('identifies "Open it" as vague target', () => {
        const res = DesktopCommandRouter.parse('Open it');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('VAGUE_TARGET');
      });

      it('identifies "Close that app" as vague target', () => {
        const res = DesktopCommandRouter.parse('Close that app');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('VAGUE_TARGET');
      });

      it('identifies "Close the application" as vague target', () => {
        const res = DesktopCommandRouter.parse('Close the application');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('VAGUE_TARGET');
      });

      it('identifies "Quit this" as vague target', () => {
        const res = DesktopCommandRouter.parse('Quit this');
        expect(res.isCommand).toBe(true);
        expect(res.intent).toBe('VAGUE_TARGET');
      });
    });
  });
});
