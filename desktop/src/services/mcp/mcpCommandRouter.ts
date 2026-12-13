export interface EmailContextItem {
  id: string;
  subject: string;
  senderName: string;
  senderEmail: string;
  senderDisplay: string;
  date: string;
  snippet: string;
  unread?: boolean;
}

export interface ParsedMcpIntent {
  isMcpIntent: boolean;
  serverId?: string;
  toolName?: string;
  parameters?: Record<string, any>;
  description?: string;
}

const ORDINAL_MAP: Record<string, number> = {
  first: 1,
  '1st': 1,
  one: 1,
  second: 2,
  '2nd': 2,
  two: 2,
  third: 3,
  '3rd': 3,
  three: 3,
  fourth: 4,
  '4th': 4,
  four: 4,
  fifth: 5,
  '5th': 5,
  five: 5,
  latest: 1,
  last: 1,
};

export class McpCommandRouter {
  public static parse(
    userPrompt: string,
    emailContext: EmailContextItem[] = []
  ): ParsedMcpIntent {
    const text = userPrompt.trim();

    // 1. Ordinal Follow-up: e.g. "Tell me about the second one", "Summarize the 2nd email", "What is the third email about?"
    const ordinalMatch = text.match(
      /(?:tell\s+me\s+about|summarize|read|open|show|explain|what\s+is)\s+(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|latest|last)(?:\s+(?:one|email|mail|message|thread))?(?:\s+about)?/i
    );
    if (ordinalMatch) {
      const ordWord = ordinalMatch[1].toLowerCase();
      const targetIndex = (ORDINAL_MAP[ordWord] || 1) - 1;

      if (emailContext && emailContext.length > targetIndex) {
        const targetEmail = emailContext[targetIndex];
        return {
          isMcpIntent: true,
          serverId: 'gmail',
          toolName: 'get_thread',
          parameters: {
            threadId: targetEmail.id,
            subject: targetEmail.subject,
          },
          description: `Retrieve details for "${targetEmail.subject}"`,
        };
      } else {
        // If context isn't cached yet, search unread and summarize the requested ordinal
        return {
          isMcpIntent: true,
          serverId: 'gmail',
          toolName: 'search_threads',
          parameters: {
            query: 'is:unread -in:draft',
            maxResults: Math.max(targetIndex + 1, 5),
            autoSummarizeIndex: targetIndex,
          },
          description: `Fetch unread emails and summarize item ${targetIndex + 1}`,
        };
      }
    }

    // 2. Keyword/Subject follow-up e.g. "Summarize the LinkedIn email", "Tell me about the Visa email"
    const namedMatch = text.match(
      /(?:tell\s+me\s+about|summarize|read|open|show|explain)\s+(?:the\s+)?(["']?([^"'\n]+?)["']?)\s+(?:email|mail|message|thread)/i
    );
    if (namedMatch && emailContext && emailContext.length > 0) {
      const keyword = namedMatch[2].toLowerCase().trim();
      const matched = emailContext.find(
        (e) =>
          e.subject.toLowerCase().includes(keyword) ||
          e.senderName.toLowerCase().includes(keyword) ||
          e.senderDisplay.toLowerCase().includes(keyword)
      );
      if (matched) {
        return {
          isMcpIntent: true,
          serverId: 'gmail',
          toolName: 'get_thread',
          parameters: {
            threadId: matched.id,
            subject: matched.subject,
          },
          description: `Retrieve details for "${matched.subject}"`,
        };
      }
    }

    // 3. Search threads / check unread emails / count emails
    // e.g. "How many unread emails do I have?", "Check my emails", "What are the mails?", "Any new emails?"
    if (
      /(?:how\s+many|do\s+i\s+have\s+any|any)\s+(?:unread\s+)?(?:emails|mails|messages|inbox)\b/i.test(text) ||
      /^(?:check|search|find|show|list|get|what\s+are)\s+(?:my\s+|the\s+)?(?:recent\s+|unread\s+|latest\s+|new\s+)?(?:emails|inbox|messages|mail|mails|threads)\b/i.test(text) ||
      /\b(?:search|check)\s+(?:my\s+)?(?:email|emails|gmail)\s+for\s+(.+)$/i.test(text) ||
      /\b(?:unread\s+emails|email\s+count|inbox\s+status)\b/i.test(text)
    ) {
      let query = 'is:unread -in:draft';
      const matchFor = text.match(/\bfor\s+["']?([^"']+)["']?$/i);
      if (matchFor && matchFor[1]) {
        query = matchFor[1].trim();
      } else if (/\ball\b/i.test(text) || /\binbox\b/i.test(text)) {
        query = 'in:inbox';
      }

      return {
        isMcpIntent: true,
        serverId: 'gmail',
        toolName: 'search_threads',
        parameters: { query, maxResults: 5 },
        description: `Search Gmail threads for "${query}"`,
      };
    }

    // 4. Summarize latest email specifically (standalone request without ordinals)
    if (
      /\b(?:summarize|brief)\s+(?:my\s+)?(?:latest|recent|newest)\s+(?:email|mail|message)\b/i.test(text)
    ) {
      if (emailContext && emailContext.length > 0) {
        return {
          isMcpIntent: true,
          serverId: 'gmail',
          toolName: 'get_thread',
          parameters: {
            threadId: emailContext[0].id,
            subject: emailContext[0].subject,
          },
          description: `Summarize latest email: "${emailContext[0].subject}"`,
        };
      }
      return {
        isMcpIntent: true,
        serverId: 'gmail',
        toolName: 'search_threads',
        parameters: {
          query: 'is:unread -in:draft',
          maxResults: 1,
          autoSummarizeIndex: 0,
        },
        description: 'Fetch and summarize latest email',
      };
    }

    // 5. List drafts
    if (/\b(?:show|list|view|check)\s+(?:my\s+)?(?:gmail\s+)?drafts\b/i.test(text)) {
      return {
        isMcpIntent: true,
        serverId: 'gmail',
        toolName: 'list_drafts',
        parameters: { maxResults: 5 },
        description: 'List Gmail drafts',
      };
    }

    // 6. Draft an email
    // e.g., "Draft an email to professor@example.com with subject Exam Question and body When is the midterm?"
    if (
      /^(?:draft|compose|create\s+draft|write\s+a\s+draft)\s+(?:an?\s+)?(?:email|reply|message)\b/i.test(text) ||
      /\bdraft\s+(?:an?\s+)?email\s+to\s+([^\s]+@[^\s]+)/i.test(text)
    ) {
      let to = 'recipient@example.com';
      let subject = 'Regarding our discussion';
      let body = 'Hello,\n\nFollowing up on our recent conversation.\n\nBest regards';

      const toMatch = text.match(/\bto\s+([^\s,]+@[^\s,]+|[a-zA-Z0-9_\-\.]+)/i);
      if (toMatch && toMatch[1]) {
        to = toMatch[1].trim();
      }

      const subjMatch = text.match(
        /\b(?:with\s+)?subject\s+["']?([^"'\n]+?)["']?(?:\s+(?:and\s+)?body|\s*$)/i
      );
      if (subjMatch && subjMatch[1]) {
        subject = subjMatch[1].trim();
      }

      const bodyMatch = text.match(/\bbody\s+["']?([\s\S]+?)["']?$/i);
      if (bodyMatch && bodyMatch[1]) {
        body = bodyMatch[1].trim();
      }

      return {
        isMcpIntent: true,
        serverId: 'gmail',
        toolName: 'create_draft',
        parameters: { to, subject, body },
        description: `Create email draft to ${to} with subject "${subject}"`,
      };
    }

    return { isMcpIntent: false };
  }
}
