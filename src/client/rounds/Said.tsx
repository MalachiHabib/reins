import { CommentBodyRenderer } from '@/client/comments/CommentBodyRenderer';
import { isAgentStarted } from '@/client/comments/threadTurn';
import { PURPLE } from '@/client/rounds/RoundParts';
import type { RoundThread } from '@/client/rounds/rounds';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import { DeleteButton } from '@/client/shared/DeleteButton';
import type { Message } from '@/review/model';

type SaidOptions = {
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
  isSmall?: boolean;
  rootId?: string;
  onDelete?: (messageId: string) => void;
};

type SaidProps = SaidOptions & {
  who: 'You' | 'Agent' | 'You, earlier' | 'Agent, earlier';
  messages: Message[];
  isMuted?: boolean;
};

export function Said({
  who,
  messages,
  isMuted,
  syntaxTheme,
  isSmall,
  rootId,
  onDelete,
}: SaidProps) {
  if (messages.length === 0) return null;
  const isAgent = who.startsWith('Agent');
  return (
    <div
      className={`border-l-2 pl-3 ${isAgent ? 'border-[#a371f7]' : 'border-github-text-muted/40'} ${isMuted ? 'opacity-70' : ''}`}
    >
      <div
        className={`text-[10px] font-semibold uppercase tracking-wide ${isAgent ? PURPLE : 'text-github-text-muted'}`}
      >
        {who}
      </div>
      <div className={`${isMuted || isSmall ? 'text-sm' : 'text-[15px]'} text-github-text-primary`}>
        {messages.map((message) => (
          <div key={message.id} className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <CommentBodyRenderer body={message.body} syntaxTheme={syntaxTheme} />
            </div>
            {onDelete && (
              <DeleteButton
                label="Delete comment"
                question={message.id === rootId ? 'Delete the whole thread?' : 'Delete?'}
                onDelete={() => onDelete(message.id)}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SaidInRound({ part, ...options }: SaidOptions & { part: RoundThread }) {
  const { thread, sent, replies } = part;
  const [root] = thread.messages;
  const isFromEarlier = root !== undefined && !sent.some(({ id }) => id === root.id);
  const said = { ...options, rootId: root?.id };
  return (
    <>
      {isFromEarlier && (
        <Said
          who={isAgentStarted(thread) ? 'Agent, earlier' : 'You, earlier'}
          messages={[root]}
          isMuted={!options.isSmall}
          {...said}
        />
      )}
      <Said who="You" messages={sent} {...said} />
      <Said who="Agent" messages={replies} {...said} />
    </>
  );
}
