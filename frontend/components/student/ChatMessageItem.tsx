'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, Check, Sparkles, X } from 'lucide-react';
import { MathContent } from '@/components/student/MathContent';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { useSmoothedText } from '@/hooks/useSmoothedStream';
import type { ChatMessage } from '@/lib/api/chat';
import type { QuizOutcome } from '@/hooks/useTopicChat';

const LONG_USER_CHAR_LIMIT = 280;
const LONG_USER_LINE_LIMIT = 6;

// ── Quiz Parser ───────────────────────────────────────────────────────────────

interface QuizOption {
  label: string; // A, B, C, D
  text: string;
}

interface QuizBlock {
  question: string;
  options: QuizOption[];
  answerLabel?: string;
}

interface ParsedContent {
  before: string;
  quiz: QuizBlock | null;
  after: string;
}

function parseExplicitQuizBlock(text: string): ParsedContent | null {
  const startTag = '[QUIZ]';
  const endTag = '[/QUIZ]';
  const startIdx = text.indexOf(startTag);
  const endIdx = text.indexOf(endTag);

  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return null;
  }

  const before = text.slice(0, startIdx).trim();
  const after = text.slice(endIdx + endTag.length).trim();
  const inner = text.slice(startIdx + startTag.length, endIdx).trim();
  const lines = inner.split('\n').map((l) => l.trim()).filter(Boolean);

  let question = '';
  const options: QuizOption[] = [];
  let answerLabel = '';

  for (const line of lines) {
    if (/^Q:/i.test(line)) {
      question = line.replace(/^Q:/i, '').trim();
    } else if (/^ANSWER:/i.test(line)) {
      answerLabel = line.replace(/^ANSWER:/i, '').trim().toUpperCase();
    } else {
      const match = line.match(/^(?:\*{0,2})([A-D])(?:\*{0,2})[\.\):]\s+(.+)/i);
      if (match) {
        options.push({ label: match[1].toUpperCase(), text: match[2].trim() });
      }
    }
  }

  if (!question || options.length < 2) {
    return null;
  }

  return { before, quiz: { question, options, answerLabel: answerLabel || undefined }, after };
}

/**
 * Fallback parser for natural LLM multiple-choice messages (e.g. when Zikora
 * asks a question followed by A) ..., B) ..., C) ..., D) ...).
 */
function parseMarkdownOptionsBlock(text: string): ParsedContent | null {
  // Skip messages that already spoil/reveal the answer inline
  if (/(?:correct\s+answer|the\s+answer\s+is)\s*[:\-]/i.test(text)) {
    return null;
  }

  const lines = text.split('\n');
  const optionLineRegex = /^\s*(?:[-*]\s+)?(?:\*{0,2})([A-D])(?:\*{0,2})[\.\)]\s+(.+)$/;

  let blockStart = -1;
  let blockEnd = -1;
  const options: QuizOption[] = [];
  const expectedOrder = ['A', 'B', 'C', 'D'];

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(optionLineRegex);
    if (match) {
      const label = match[1].toUpperCase();
      if (options.length === 0 && label === 'A') {
        blockStart = i;
        blockEnd = i;
        options.push({ label, text: match[2].trim() });
      } else if (options.length > 0 && label === expectedOrder[options.length]) {
        blockEnd = i;
        options.push({ label, text: match[2].trim() });
      }
    } else if (options.length > 0 && lines[i].trim() !== '') {
      // Stop collecting if non-empty non-option text interrupts
      break;
    }
  }

  // Require at least A, B, C (3 consecutive options) so normal prose isn't misdetected
  if (options.length < 3 || blockStart === -1) {
    return null;
  }

  const before = lines.slice(0, blockStart).join('\n').trim();
  const after = lines.slice(blockEnd + 1).join('\n').trim();

  return {
    before,
    quiz: {
      question: '',
      options,
    },
    after,
  };
}

function parseQuizBlock(text: string): ParsedContent {
  return (
    parseExplicitQuizBlock(text) ??
    parseMarkdownOptionsBlock(text) ?? {
      before: text,
      quiz: null,
      after: '',
    }
  );
}

// ── Quiz Card ─────────────────────────────────────────────────────────────────

function QuizCard({
  quiz,
  questionNumber,
  disabled,
  onSelectOption,
  onScored,
}: {
  quiz: QuizBlock;
  questionNumber?: number;
  disabled?: boolean;
  onSelectOption?: (replyText: string) => void;
  onScored?: (correct: boolean, question?: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const hasAnswerKey = Boolean(quiz.answerLabel);
  const isCorrectAnswer = confirmed && hasAnswerKey && selected === quiz.answerLabel;

  // Collapse previously graded quiz cards cleanly once a later turn arrives
  useEffect(() => {
    if (disabled && confirmed && hasAnswerKey) {
      setCollapsed(true);
    }
  }, [disabled, confirmed, hasAnswerKey]);

  const handleChoose = (opt: QuizOption) => {
    if (confirmed || disabled) return;
    setSelected(opt.label);
  };

  const handleCheckAnswer = () => {
    if (!selected || confirmed || disabled) return;
    const chosen = quiz.options.find((o) => o.label === selected);
    if (!chosen) return;

    setConfirmed(true);

    if (hasAnswerKey && quiz.answerLabel) {
      onScored?.(chosen.label === quiz.answerLabel, quiz.question);
    } else if (onSelectOption) {
      // No inline answer key: send choice to Zikora immediately for grading
      onSelectOption(`My answer is ${chosen.label}: ${chosen.text}`);
    }
  };

  const handleNextQuestion = () => {
    if (!selected || !onSelectOption) return;
    const chosen = quiz.options.find((o) => o.label === selected);
    if (!chosen) return;
    onSelectOption(
      `My answer is ${chosen.label}: ${chosen.text}. Give me the next multiple-choice question (A, B, C, D) in [QUIZ] format.`,
    );
  };

  const handleExplainWithZikora = () => {
    if (!onSelectOption || !quiz.answerLabel) return;
    const correctOpt = quiz.options.find((o) => o.label === quiz.answerLabel);
    onSelectOption(
      `Explain simply why ${quiz.answerLabel}${correctOpt ? ` (${correctOpt.text})` : ''} is the right answer to: "${quiz.question}"`,
    );
  };

  if (collapsed && confirmed && hasAnswerKey) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        className="my-1.5 flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-bg-2/70 px-3.5 py-2.5 text-left hover:bg-bg-2 transition-colors"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-white ${
              isCorrectAnswer ? 'bg-brand' : 'bg-danger'
            }`}
          >
            {isCorrectAnswer ? <Check size={11} strokeWidth={3} /> : <X size={11} strokeWidth={3} />}
          </span>
          <span className="truncate text-[13px] font-medium text-ink">
            {questionNumber ? `Q${questionNumber} · ` : ''}
            {quiz.question || 'Quiz question'}
          </span>
        </div>
        <span
          className={`flex-shrink-0 text-[12px] font-semibold ${
            isCorrectAnswer ? 'text-brand' : 'text-danger'
          }`}
        >
          {isCorrectAnswer ? 'Correct' : 'Missed'}
        </span>
      </button>
    );
  }

  return (
    <div className="my-2 rounded-3xl border border-border bg-bg-2/55 p-4 space-y-3.5">
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-ink">
          {questionNumber ? `Question ${questionNumber}` : 'Quiz check'}
        </span>
        <span className="text-[12px] font-medium text-muted">Multiple choice</span>
      </div>

      {/* Question text */}
      {quiz.question && (
        <p className="text-[15.5px] font-bold text-ink leading-snug">{quiz.question}</p>
      )}

      {/* Options */}
      <div className="flex flex-col gap-2">
        {quiz.options.map((opt) => {
          const isSelected = selected === opt.label;
          const isCorrect = hasAnswerKey && opt.label === quiz.answerLabel;

          let cardClass =
            'flex items-center justify-between gap-3 w-full rounded-2xl border px-3.5 py-3 text-left text-[14px] font-medium transition-all';

          if (!confirmed) {
            if (isSelected) {
              cardClass += ' border-2 border-ink bg-card text-ink';
            } else if (disabled) {
              cardClass += ' border-border bg-card text-muted cursor-not-allowed opacity-70';
            } else {
              cardClass += ' border-border bg-card text-ink hover:border-border-2 active:scale-[0.99] cursor-pointer';
            }
          } else if (hasAnswerKey) {
            if (isCorrect) {
              cardClass += ' border-2 border-brand bg-brand-tint/70 text-ink cursor-default';
            } else if (isSelected) {
              cardClass += ' border-2 border-danger bg-danger-bg text-ink cursor-default';
            } else {
              cardClass += ' border-border bg-card text-muted cursor-default opacity-65';
            }
          } else if (isSelected) {
            cardClass += ' border-2 border-brand bg-brand-tint text-ink cursor-default';
          } else {
            cardClass += ' border-border bg-card text-muted cursor-default opacity-65';
          }

          return (
            <button
              key={opt.label}
              type="button"
              onClick={() => handleChoose(opt)}
              disabled={confirmed || disabled}
              className={cardClass}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[12px] font-bold transition-colors ${
                    confirmed && hasAnswerKey && isCorrect
                      ? 'bg-brand text-white'
                      : confirmed && hasAnswerKey && isSelected && !isCorrect
                      ? 'bg-danger text-white'
                      : !confirmed && isSelected
                      ? 'bg-ink text-on-ink'
                      : confirmed && isSelected
                      ? 'bg-brand text-white'
                      : 'bg-bg-2 text-muted'
                  }`}
                >
                  {confirmed && hasAnswerKey && isCorrect ? (
                    <Check size={13} strokeWidth={3} />
                  ) : confirmed && hasAnswerKey && isSelected && !isCorrect ? (
                    <X size={13} strokeWidth={3} />
                  ) : (
                    opt.label
                  )}
                </span>
                <span className="leading-snug">{opt.text}</span>
              </div>

              {confirmed && hasAnswerKey && isCorrect && (
                <span className="flex-shrink-0 text-[12px] font-semibold text-brand">Correct</span>
              )}
              {confirmed && hasAnswerKey && isSelected && !isCorrect && (
                <span className="flex-shrink-0 text-[12px] font-semibold text-danger">Your answer</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Pre-submit Check answer pill */}
      {!confirmed && (
        <button
          type="button"
          onClick={handleCheckAnswer}
          disabled={!selected || disabled}
          className="w-full min-h-[46px] rounded-full bg-ink text-on-ink text-[14.5px] font-semibold hover:opacity-90 active:scale-[0.99] transition-all disabled:bg-bg-3 disabled:text-faint disabled:cursor-not-allowed"
        >
          Check answer
        </button>
      )}

      {/* Instant graded feedback card + Explain / Next actions */}
      {confirmed && hasAnswerKey && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-border bg-card px-4 py-3.5 space-y-2">
            <div className="flex items-center gap-1.5">
              {isCorrectAnswer ? (
                <>
                  <Check size={14} strokeWidth={2.8} className="text-brand" />
                  <span className="text-[13px] font-bold text-brand">Correct</span>
                </>
              ) : (
                <>
                  <AlertCircle size={14} strokeWidth={2.5} className="text-danger" />
                  <span className="text-[13px] font-bold text-danger">Not quite</span>
                </>
              )}
            </div>

            {!isCorrectAnswer && (
              <p className="text-[13px] text-ink leading-relaxed">
                The correct answer is{' '}
                <span className="font-semibold">
                  {quiz.answerLabel}:{' '}
                  {quiz.options.find((o) => o.label === quiz.answerLabel)?.text ?? ''}
                </span>
                .
              </p>
            )}

            {onSelectOption && !disabled && (
              <button
                type="button"
                onClick={handleExplainWithZikora}
                className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-brand hover:underline pt-0.5"
              >
                <Sparkles size={13} strokeWidth={2.2} />
                <span>Explain this with Zikora</span>
              </button>
            )}
          </div>

          {onSelectOption && !disabled && (
            <button
              type="button"
              onClick={handleNextQuestion}
              className="w-full min-h-[46px] rounded-full bg-ink text-on-ink text-[14.5px] font-semibold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.99] transition-all"
            >
              <span>Next question</span>
              <ArrowRight size={15} strokeWidth={2.2} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Quiz Complete Summary Card (driven strictly by real session outcomes) ─────

export function QuizResultsCard({
  outcomes,
  onReviewMissed,
  onNewQuiz,
  onBackToTopic,
}: {
  outcomes: QuizOutcome[];
  onReviewMissed?: (missedQuestions: string[]) => void;
  onNewQuiz?: () => void;
  onBackToTopic?: () => void;
}) {
  if (outcomes.length === 0) return null;

  const total = outcomes.length;
  const correct = outcomes.filter((o) => o.correct).length;
  const missed = outcomes.filter((o) => !o.correct);

  return (
    <div className="my-2 space-y-3">
      <div className="rounded-3xl border border-border bg-bg-2/55 p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-brand ring-4 ring-brand/15 text-white">
            <Check size={20} strokeWidth={2.8} />
          </div>
          <div>
            <p className="text-[12px] font-medium text-muted">Quiz complete</p>
            <p className="text-[22px] font-bold tracking-tight text-ink leading-tight tabular-nums">
              {correct} of {total} correct
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {outcomes.map((o, idx) => (
            <div key={idx} className="flex flex-col items-center gap-1">
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full text-white ${
                  o.correct ? 'bg-brand' : 'bg-danger'
                }`}
              >
                {o.correct ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}
              </span>
              <span className="text-[11px] font-medium text-muted tabular-nums">Q{idx + 1}</span>
            </div>
          ))}
        </div>

        {missed.length > 0 && (
          <div className="rounded-2xl bg-card border border-border px-4 py-3 text-[13px] leading-relaxed">
            <p className="font-bold text-ink">
              {missed.length} {missed.length === 1 ? 'question' : 'questions'} to look at again
            </p>
            <p className="mt-0.5 text-muted">
              {missed
                .map((m, i) => m.question || `Question ${i + 1}`)
                .slice(0, 2)
                .join(' · ')}
            </p>
          </div>
        )}
      </div>

      {missed.length > 0 && onReviewMissed && (
        <button
          type="button"
          onClick={() =>
            onReviewMissed(
              missed.map((m) => m.question).filter((q): q is string => Boolean(q)),
            )
          }
          className="w-full min-h-[48px] rounded-full bg-ink text-on-ink text-[14.5px] font-semibold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.99] transition-all"
        >
          <span>
            {missed.length === 1 ? 'Review the one I missed' : `Review ${missed.length} missed questions`}
          </span>
          <ArrowRight size={15} strokeWidth={2.2} />
        </button>
      )}

      {(onNewQuiz || onBackToTopic) && (
        <div className="grid grid-cols-2 gap-2.5">
          {onNewQuiz && (
            <button
              type="button"
              onClick={onNewQuiz}
              className="min-h-[44px] rounded-full bg-bg-2 text-ink text-[13.5px] font-semibold hover:bg-bg-3 transition-colors"
            >
              New quiz
            </button>
          )}
          {onBackToTopic && (
            <button
              type="button"
              onClick={onBackToTopic}
              className="min-h-[44px] rounded-full bg-bg-2 text-ink text-[13.5px] font-semibold hover:bg-bg-3 transition-colors"
            >
              Back to topic
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function ThinkingDots() {
  return (
    <div className="flex items-center gap-1.5 py-2" aria-label="Zikora is thinking">
      <span className="h-2 w-2 animate-bounce rounded-full bg-brand/60" style={{ animationDelay: '0ms' }} />
      <span className="h-2 w-2 animate-bounce rounded-full bg-brand/60" style={{ animationDelay: '160ms' }} />
      <span className="h-2 w-2 animate-bounce rounded-full bg-brand/60" style={{ animationDelay: '320ms' }} />
    </div>
  );
}

function UserMessageCard({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false);
  const lineCount = content.split('\n').length;
  const isLong = content.length > LONG_USER_CHAR_LIMIT || lineCount > LONG_USER_LINE_LIMIT;

  return (
    <div className="flex justify-end">
      <div className="relative max-w-[85%] rounded-2xl border border-border bg-bg-2 px-4 py-2.5 text-ink">
        <div className={!expanded && isLong ? 'max-h-[168px] overflow-hidden relative' : ''}>
          <p className="text-[14.5px] leading-[1.6] text-ink whitespace-pre-wrap break-words">
            {content}
          </p>
          {!expanded && isLong && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-bg-2 via-bg-2/85 to-transparent"
            />
          )}
        </div>
        {isLong && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="mt-1 text-[12.5px] font-medium text-muted hover:text-ink transition-colors"
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Assistant message with optional embedded quiz ─────────────────────────────

function AssistantContent({
  displayedText,
  isRevealing,
  interactiveDisabled,
  questionNumber,
  onSelectOption,
  onScored,
}: {
  displayedText: string;
  isRevealing: boolean;
  interactiveDisabled?: boolean;
  questionNumber?: number;
  onSelectOption?: (replyText: string) => void;
  onScored?: (correct: boolean, question?: string) => void;
}) {
  const { before, quiz, after } = parseQuizBlock(displayedText);

  return (
    <div className="w-full min-w-0 space-y-1">
      {before && (
        <ErrorBoundary fallback={<div className="text-[13px] text-danger">Failed to render.</div>}>
          <MathContent
            content={before}
            allowBlock={true}
            isStreaming={isRevealing}
            className="text-[15px] leading-[1.72] text-ink [&_.math-para]:mb-3.5 [&_.math-para]:text-[15px] [&_.math-para]:leading-[1.72] [&_.math-para]:text-ink"
          />
        </ErrorBoundary>
      )}
      {quiz && !isRevealing && (
        <QuizCard
          quiz={quiz}
          questionNumber={questionNumber}
          disabled={interactiveDisabled}
          onSelectOption={onSelectOption}
          onScored={onScored}
        />
      )}
      {after && (
        <ErrorBoundary fallback={<div className="text-[13px] text-danger">Failed to render.</div>}>
          <MathContent
            content={after}
            allowBlock={true}
            isStreaming={false}
            className="text-[15px] leading-[1.72] text-ink [&_.math-para]:mb-3.5 [&_.math-para]:text-[15px] [&_.math-para]:leading-[1.72] [&_.math-para]:text-ink"
          />
        </ErrorBoundary>
      )}
    </div>
  );
}

// ── Main export ───────────────────────────────────────────────────────────────

export function ChatMessageItem({
  message,
  isStreaming,
  interactiveDisabled = false,
  questionNumber,
  onStreamAdvance,
  onSelectOption,
  onScored,
}: {
  message: ChatMessage;
  isStreaming: boolean;
  interactiveDisabled?: boolean;
  questionNumber?: number;
  onStreamAdvance?: () => void;
  onSelectOption?: (replyText: string) => void;
  onScored?: (correct: boolean, question?: string) => void;
}) {
  const { displayedText, isRevealing } = useSmoothedText(message.content, isStreaming);

  useEffect(() => {
    if (isRevealing) {
      onStreamAdvance?.();
    }
  }, [displayedText, isRevealing, onStreamAdvance]);

  if (message.role === 'user') {
    return <UserMessageCard content={message.content} />;
  }

  const showThinking = isStreaming && message.content === '';

  return (
    <div className="w-full min-w-0">
      {showThinking ? (
        <ThinkingDots />
      ) : (
        <AssistantContent
          displayedText={displayedText}
          isRevealing={isRevealing}
          interactiveDisabled={interactiveDisabled}
          questionNumber={questionNumber}
          onSelectOption={onSelectOption}
          onScored={onScored}
        />
      )}
    </div>
  );
}
