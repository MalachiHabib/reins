import { useCallback, useMemo, useState } from 'react';

import type { DiffFile } from '@/types/diff';
import type { CodeSpot } from '@/review/model';
import { getAgentState, type ReviewSubmissions } from '@/review/agentStatus';
import { isOpenQuestion } from '@/review/immediateQuestions';
import type { LookPaneProps } from '@/client/looks/LookPane';
import type { useReview } from '@/client/useReview';

type UseLookPaneOptions = {
  review: ReturnType<typeof useReview>;
  report: (action: Promise<unknown>) => void;
};

export function useLookPane({ review, report }: UseLookPaneOptions) {
  const { comments, questions, ask, buildQuestion, dropQuestion } = review;
  const [lookAt, setLookAt] = useState<(CodeSpot & { id?: string }) | null>(null);
  const openQuestions = useMemo(() => {
    const commentIds = new Set(comments.map(({ id }) => id));
    return questions.filter((question) => isOpenQuestion(question, commentIds));
  }, [questions, comments]);
  const openLook = useCallback(
    (spot: CodeSpot, body?: string) => {
      const known = openQuestions.find(
        (question) =>
          question.file === spot.file && question.start <= spot.end && question.end >= spot.start,
      );
      setLookAt(known ?? spot);
      if (!body) {
        return;
      }
      const asking = ask({ ...spot, id: known?.id, body });
      report(asking.then((question) => setLookAt((at) => (at ? question : at))));
    },
    [ask, openQuestions, report],
  );
  const activeQuestion = lookAt?.id
    ? openQuestions.find((question) => question.id === lookAt.id)
    : undefined;

  const lookPaneProps = (view: {
    submissions: ReviewSubmissions | null;
    filesByPath: Map<string, DiffFile>;
    version: number;
    syntaxTheme: LookPaneProps['syntaxTheme'];
  }): LookPaneProps | null =>
    lookAt && {
      spot: lookAt,
      question: activeQuestion,
      agent: view.submissions ? getAgentState(view.submissions) : 'away',
      changedFiles: new Set(view.filesByPath.keys()),
      version: view.version,
      syntaxTheme: view.syntaxTheme,
      onAsk: async (body, viewing) => {
        const { file, start, end } = lookAt;
        try {
          const id = activeQuestion?.id;
          const question = await ask({ file, start, end, id, body, viewing });
          setLookAt((now) => (now ? question : now));
          return true;
        } catch {
          return false;
        }
      },
      onBuild: (answerId, note) => {
        if (!activeQuestion) {
          return;
        }
        report(buildQuestion(activeQuestion.id, answerId, note).then(() => setLookAt(null)));
      },
      onDrop: () => {
        if (activeQuestion) {
          report(dropQuestion(activeQuestion.id));
        }
        setLookAt(null);
      },
      onClose: () => setLookAt(null),
    };

  return { lookAt, setLookAt, openQuestions, openLook, lookPaneProps };
}
