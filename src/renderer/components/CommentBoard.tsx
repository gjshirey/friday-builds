import { useMemo, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { MessageSquare, Send, Trash2 } from 'lucide-react';
import type { CommentReactionKey, JamComment } from '@shared/types/domain';
import { useSnapshot } from '../state/AppContext';
import { dateLabel, voterIdFor } from '../state/presentation';
import { Button } from './ui';

const REACTIONS: ReadonlyArray<{ key: CommentReactionKey; emoji: string; label: string }> = [
  { key: 'fire', emoji: '🔥', label: 'Fire' },
  { key: 'trophy', emoji: '🏆', label: 'Trophy' },
  { key: 'gamepad', emoji: '🎮', label: 'GG' },
  { key: 'skull', emoji: '💀', label: 'Skull' },
];

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.length === 1
    ? parts[0].slice(0, 2).toUpperCase()
    : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function CommentAvatar({ comment }: { comment: JamComment }) {
  const [failed, setFailed] = useState(false);
  if (comment.authorAvatarUrl && !failed) {
    return (
      <img
        className="comment-avatar"
        src={comment.authorAvatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  return <span className="comment-avatar comment-avatar--fallback">{initialsFor(comment.authorName)}</span>;
}

export function CommentBoard({
  jamId,
  gameId,
  title = 'Comment Board',
  placeholder = 'Drop feedback, high scores, or banter…',
  compact = false,
}: {
  jamId: string;
  gameId?: string;
  title?: string;
  placeholder?: string;
  compact?: boolean;
}) {
  const { data, actions, pending } = useSnapshot();
  const [draft, setDraft] = useState('');
  const viewerId = voterIdFor(data.auth);
  const posting = pending.has('comment-add:' + (gameId ?? jamId));

  const comments = useMemo(() => {
    const all = data.config.comments ?? [];
    return all.filter((entry) => (gameId ? entry.gameId === gameId : entry.jamId === jamId && !entry.gameId));
  }, [data.config.comments, jamId, gameId]);

  async function submitComment() {
    const trimmed = draft.trim();
    if (!trimmed || posting) return;
    if (await actions.addComment({ jamId, ...(gameId ? { gameId } : {}), body: trimmed })) {
      setDraft('');
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitComment();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void submitComment();
    }
  }

  const content = (
    <div className="comment-board">
      <form className="comment-composer" onSubmit={handleSubmit}>
        <textarea
          rows={compact ? 2 : 3}
          maxLength={1200}
          disabled={posting}
          value={draft}
          placeholder={placeholder}
          aria-label={title}
          onKeyDown={handleKeyDown}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="comment-composer-bar">
          <span className="muted">Ctrl+Enter to post</span>
          <Button type="submit" size="small" variant="primary" busy={posting} disabled={!draft.trim()}>
            <Send /> Post
          </Button>
        </div>
      </form>

      {comments.length > 0 ? (
        <ul className="comment-list">
          {comments.map((comment) => {
            const isOwner = comment.authorId === viewerId;
            const deleting = pending.has('comment-del:' + comment.id);
            return (
              <li key={comment.id} className="comment-item">
                <CommentAvatar comment={comment} />
                <div className="comment-content">
                  <div className="comment-header">
                    <strong>{comment.authorName}</strong>
                    <span className="muted">{dateLabel(comment.createdAt, true)}</span>
                    {isOwner && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="comment-delete"
                        busy={deleting}
                        aria-label="Delete comment"
                        title="Delete comment"
                        onClick={() => void actions.deleteComment(comment.id)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                  <p className="comment-body">{comment.body}</p>
                  <div className="comment-reactions" role="group" aria-label="Reactions">
                    {REACTIONS.map(({ key, emoji, label }) => {
                      const voters = comment.reactions[key] ?? [];
                      const reacted = voters.includes(viewerId);
                      const busy = pending.has('comment-react:' + comment.id + ':' + key);
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`reaction-chip${reacted ? ' active' : ''}`}
                          aria-pressed={reacted}
                          aria-label={`${label} (${voters.length})`}
                          disabled={busy}
                          onClick={() => void actions.toggleCommentReaction({ commentId: comment.id, reaction: key })}
                        >
                          <span>{emoji}</span>
                          {voters.length > 0 && <span className="mono">{voters.length}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted comment-empty">No comments yet. Start the thread!</p>
      )}
    </div>
  );

  if (compact) {
    return (
      <div className="detail-section">
        <h3><MessageSquare size={17} /> {title} <span className="section-count">{comments.length}</span></h3>
        {content}
      </div>
    );
  }

  return (
    <section className="panel comment-board-panel" aria-label={title}>
      <div className="section-heading">
        <div>
          <h2><MessageSquare size={18} /> {title} <span className="section-count">{comments.length}</span></h2>
          <p>Syncs with everyone in your jam repo.</p>
        </div>
      </div>
      {content}
    </section>
  );
}
