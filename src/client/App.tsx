import { WHOLE_REVIEW } from '@/review/comments';
import type { CommentThread, FileComment } from '@/client/types';
import { Settings, FileText } from 'lucide-react';
import { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from 'react';

import type { FileChange } from '@/types/diff';
import type { CommentTrigger } from '@/client/comments/useLineCommenting';
import type { ThreadProps } from '@/client/diff/diffChunkProps';
import { lineSpan } from '@/utils/lineSpan';
import { createDiffSelection, getDiffSelectionKey } from '@/utils/diffSelection';

import { ChangedLines } from '@/client/rounds/ChangedLines';
import { ArrivalCard, RoundSteps, useArrival, useRoundStep } from '@/client/rounds/RoundSteps';
import { CommentThreadCard, ThreadFooterContext } from '@/client/comments/CommentThreadCard';
import { RoundAsks } from '@/client/rounds/RoundAsks';
import { ThreadChangesFooter, viewIdsOf } from '@/client/rounds/RoundParts';
import { DiagramViewsContext } from '@/client/comments/CommentBodyRenderer';
import { LookPane } from '@/client/looks/LookPane';
import { LookContext } from '@/client/looks/LookContext';
import { useAlsoChanged, useLatestChanges, useThreadHistories } from '@/client/rounds/useRounds';
import { WholeChange } from '@/client/diff/WholeChange';
import { CodeViewTabs } from '@/client/diff/CodeViewTabs';
import { MainTabs } from '@/client/shared/MainTabs';
import { ReviewSidebar } from '@/client/shared/ReviewSidebar';
import { DiffViewer } from '@/client/diff/DiffViewer';
import { HelpModal } from '@/client/shared/HelpModal';
import { NoiseFilterButton } from '@/client/diff/NoiseFilterButton';
import { ReviewBanner } from '@/client/shared/ReviewBanner';
import { SendBar } from '@/client/rounds/SendBar';
import { SaveFailed } from '@/client/shared/SaveFailed';
import { SettingsModal } from '@/client/settings/SettingsModal';
import { WordHighlightProvider } from '@/client/syntax/WordHighlightContext';
import { usePageState } from '@/client/page/usePageState';
import { useSharedAppearance } from '@/client/settings/useSharedAppearance';
import { useNoiseFilter } from '@/client/diff/useNoiseFilter';
import { useCollapsedFiles } from '@/client/diff/useCollapsedFiles';
import { useDiffData } from '@/client/diff/useDiffData';
import { useFileChunks, useRevealedThreads } from '@/client/diff/useFileChunks';
import { useLayoutSettings } from '@/client/settings/useLayoutSettings';
import { useLookPane } from '@/client/looks/useLookPane';
import { useReviewThreads } from '@/client/comments/useReviewThreads';
import { useReview } from '@/client/useReview';
import { useKeyboardNavigation } from '@/client/keyboard/useKeyboardNavigation';
import { useTabKeys } from '@/client/keyboard/useTabKeys';
import { useLazyDiffRendering } from '@/client/diff/useLazyDiffRendering';
import { useViewedFiles } from '@/client/diff/useViewedFiles';
import { findCommentPosition } from '@/client/comments/commentPosition';
import { closeEmptyCommentForms, flashThread } from '@/client/comments/commentDom';
import { isPipedDiff, wholeFileUnavailableReason } from '@/client/diff/fileView';
import {
  isPlanWidget,
  PlanModal,
  planThreadPath,
  type PlanFocus,
} from '@/client/widgets/PlanModal';
import { ReviewOverview, type WidgetComments } from '@/client/widgets/ReviewOverview';
import { NOISE_REQUEST_PREFIX } from '@/utils/reviewProtocol';

const CodeLens = lazy(() => import('@/client/widgets/CodeLens'));

const EMPTY_COMMENT_THREADS: CommentThread[] = [];
const NO_CHANGES: FileChange[] = [];

type MainView = 'overview' | 'files';

function App() {
  const { state, refresh } = usePageState();
  const { code: codeVersion, talk, agent: submissions } = state?.review ?? {};
  const {
    rawDiffData,
    setDiffData,
    diffDataVersion,
    fetchDiffData,
    ignoreWhitespace,
    setIgnoreWhitespace,
    loading,
    error,
  } = useDiffData(codeVersion);
  const { diffMode, changeDiffMode, sidebarWidth, isResizingSidebar, startSidebarResize } =
    useLayoutSettings();
  const review = useReview(talk);
  const noise = useNoiseFilter(rawDiffData, review.hidden, talk);
  const diffData = noise.diff;
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [planFocus, setPlanFocus] = useState<PlanFocus | null>(null);
  const [mainView, setMainView] = useState<MainView>('files');
  const hasDiagrams = diffData?.widgets?.some((widget) => !isPlanWidget(widget)) ?? false;
  const activeView = hasDiagrams ? mainView : 'files';
  const [askFocus, setAskFocus] = useState<string | null>(null);
  const clearAskFocus = useCallback(() => setAskFocus(null), []);
  const diffScrollContainerRef = useRef<HTMLElement | null>(null);

  const selection =
    diffData?.baseCommitish && diffData.targetCommitish
      ? createDiffSelection(
          diffData.baseCommitish,
          diffData.targetCommitish,
          diffData.requestedBaseMode,
        )
      : null;
  const selectionKey = selection && getDiffSelectionKey(selection);
  const reviewKey = selectionKey
    ? `${diffData?.repositoryId ?? 'default'}:${selectionKey}`
    : 'review';

  const { settings, updateSettings } = useSharedAppearance();

  const { comments, rounds, addThread, replyToThread, updateMessage, removeThread, removeMessage } =
    review;
  const [hasFailedToSave, setHasFailedToSave] = useState(false);
  const report = useCallback((action: Promise<unknown>) => {
    setHasFailedToSave(false);
    action.catch((saveError: unknown) => {
      console.error('Failed to save:', saveError);
      setHasFailedToSave(true);
    });
  }, []);
  const handleRemoveThread = useCallback(
    (threadId: string) => report(removeThread(threadId)),
    [removeThread, report],
  );
  const handleRemoveMessage = useCallback(
    (threadId: string, messageId: string) => report(removeMessage(threadId, messageId)),
    [removeMessage, report],
  );
  const latestChanges = useLatestChanges(rounds, diffDataVersion);
  const { lookAt, setLookAt, openLooks, openLook, lookPaneProps } = useLookPane({ review, report });
  const threadHistories = useThreadHistories(diffDataVersion, rounds.length, comments.length);
  const [viewRound, setViewRound] = useRoundStep(rounds);
  const arrival = useArrival(rounds, viewRound);
  const alsoChanged = useAlsoChanged(viewRound, diffDataVersion);
  const roundFooter = useCallback(
    (thread: CommentThread) =>
      thread.isUnsent && thread.messages.length === 1 ? null : (
        <ThreadChangesFooter history={threadHistories[thread.id]} only={viewRound ?? undefined} />
      ),
    [threadHistories, viewRound],
  );

  const {
    viewedFiles,
    changedSinceViewedFiles,
    hasLoadedInitialViewedFiles,
    toggleFileViewed,
    setFilesViewed,
    clearViewedFiles,
  } = useViewedFiles({
    baseCommitish: selection?.baseCommitish,
    targetCommitish: selection?.targetCommitish,
    baseMode: selection?.baseMode,
    currentCommitHash: diffData?.commit,
    repositoryId: diffData?.repositoryId,
    initialFiles: diffData?.files,
    autoViewedPatterns: settings.autoViewedPatterns,
  });

  const hasCleanedRef = useRef(false);
  const shouldClear = diffData?.clearComments;
  useEffect(() => {
    if (!shouldClear || hasCleanedRef.current) return;
    hasCleanedRef.current = true;
    clearViewedFiles();
  }, [shouldClear, clearViewedFiles]);

  const {
    renderedFilePaths,
    ensureFileRendered,
    ensureFilesRenderedUpTo,
    registerLazyFileContainer,
    scrollFileIntoDiffContainer,
    isFileScrolledPastContainerTop,
  } = useLazyDiffRendering({
    diffData,
    diffScrollContainerRef,
    setDiffData,
  });

  const {
    collapsedFiles,
    toggleFileReviewed,
    toggleFolderReviewed,
    toggleFileCollapsed,
    toggleAllFilesCollapsed,
  } = useCollapsedFiles({
    diffData,
    resolvedSelectionKey: selectionKey,
    viewedFiles,
    hasLoadedInitialViewedFiles,
    toggleFileViewed,
    setFilesViewed,
    isFileScrolledPastContainerTop,
    scrollFileIntoDiffContainer,
  });

  const {
    filesByPath,
    navigableFiles,
    chunksOf,
    codeView,
    wholeFiles,
    toggleWholeFile,
    isExpandLoading,
    expandLines,
    expandAllBetweenChunks,
    prefetchFileContent,
  } = useFileChunks({ diffData, diffDataVersion, renderedFilePaths, collapsedFiles });

  const widgetFilePaths = useMemo(
    () => new Set((diffData?.widgets ?? []).flatMap((widget) => widget.file?.path ?? [])),
    [diffData],
  );

  const {
    normalizedThreads,
    showAuthorBadges,
    split,
    wholeChangeNotes,
    threadsByFile,
    addressed,
    cardThreads,
    cardsByFile,
  } = useReviewThreads({
    comments,
    threadHistories,
    rounds,
    navigableFiles,
    filesByPath,
    widgetFilePaths,
  });
  useRevealedThreads({ threadsByFile, filesByPath, chunksOf, diffDataVersion, expandLines });

  const [commentTrigger, setCommentTrigger] = useState<CommentTrigger | null>(null);
  const hoveredFileIndexRef = useRef<number | null>(null);
  const getHoveredFileIndex = useCallback(() => hoveredFileIndexRef.current, []);

  const areMainTabsShown = viewRound === null && lookAt === null;
  useTabKeys<MainView>({
    tabs: hasDiagrams ? ['files', 'overview'] : ['files'],
    current: activeView,
    onChange: setMainView,
    enabled: areMainTabsShown,
  });

  const { cursor, isHelpOpen, setIsHelpOpen, setCursorPosition, rememberFilePosition } =
    useKeyboardNavigation({
      files: navigableFiles,
      comments: cardThreads,
      viewMode: diffMode,
      reviewedFiles: viewedFiles,
      onToggleReviewed: (path) => void toggleFileReviewed(path),
      onToggleWholeFile: toggleWholeFile,
      getHoveredFileIndex,
      enabled: lookAt === null,
      isShowingFiles: viewRound === null && activeView === 'files',
      onLook: (file, line) => openLook({ file, start: line, end: line }),
      bracketsStepFiles: rounds.length === 0,
      onCreateComment: () => {
        if (cursor) setCommentTrigger(cursor);
      },
      onRefresh: () => void fetchDiffData(),
    });

  const handleViewedButtonToggle = useCallback(
    (filePath: string) => {
      void toggleFileReviewed(filePath);
      const fileIndex = diffData?.files.findIndex((file) => file.path === filePath) ?? -1;
      if (fileIndex !== -1) rememberFilePosition(fileIndex);
    },
    [toggleFileReviewed, diffData, rememberFilePosition],
  );

  const isCursorAwaitingRender = useRef(false);
  useEffect(() => {
    if (!diffData || !cursor) return;

    const filePath = diffData.files[cursor.fileIndex]?.path;
    if (!filePath) return;

    if (!renderedFilePaths.has(filePath)) {
      isCursorAwaitingRender.current = true;
      ensureFilesRenderedUpTo(filePath);
    } else if (isCursorAwaitingRender.current && chunksOf(filePath).length > 0) {
      isCursorAwaitingRender.current = false;
      setCursorPosition(cursor);
    }
  }, [cursor, diffData, chunksOf, ensureFilesRenderedUpTo, renderedFilePaths, setCursorPosition]);

  const handleLineClick = useCallback(
    (fileIndex: number, chunkIndex: number, lineIndex: number, side: 'left' | 'right') => {
      setCursorPosition({ fileIndex, chunkIndex, lineIndex, side });
    },
    [setCursorPosition],
  );

  const clearCommentTrigger = useCallback(() => setCommentTrigger(null), []);

  const handleAddComment = useCallback(
    async ({ file, line, body, codeContent, side }: FileComment): Promise<void> => {
      await addThread({
        filePath: file,
        body,
        side: side || 'new',
        line: typeof line === 'number' ? line : { start: line[0], end: line[1] },
        codeSnapshot: codeContent === undefined ? undefined : { content: codeContent },
      });
    },
    [addThread],
  );

  const sendToAgent = async () => {
    await review.send();
    await refresh();
  };
  const handleSendToAgent = async () => {
    const sending = sendToAgent();
    report(sending);
    await sending.catch(() => {});
  };

  const handleDescribeNoise = (description: string) =>
    report(
      handleAddComment({
        file: WHOLE_REVIEW,
        line: 1,
        body: `${NOISE_REQUEST_PREFIX} ${description}`,
      }),
    );

  const handleSelectConversation = (thread: CommentThread) => {
    const page = (diffData?.widgets ?? [])
      .filter(isPlanWidget)
      .findIndex((plan, index) => planThreadPath(plan, index) === thread.file);
    if (page >= 0) {
      setPlanFocus({ page, line: lineSpan(thread.line)[0] });
      return;
    }
    if (!widgetFilePaths.has(thread.file)) setMainView('files');
    if (filesByPath.has(thread.file)) ensureFilesRenderedUpTo(thread.file);
    const position = diffData && findCommentPosition(thread, diffData.files);
    if (position) setCursorPosition(position);
    flashThread(thread.id);
  };

  const handleJumpToDraft = (thread: CommentThread) => {
    const asked = [...split.contents]
      .toReversed()
      .find((content) =>
        [...content.general, ...content.threads].some(
          (part) => part.thread.id === thread.id && part.sent.length > 0,
        ),
      );
    if (asked) {
      setAskFocus(thread.id);
      setViewRound(asked.round.n);
      return;
    }
    setViewRound(null);
    window.setTimeout(() => handleSelectConversation(thread), 50);
  };

  const handleGlobalClick = (e: React.MouseEvent) => {
    setCursorPosition(null);

    const target = e.target as HTMLElement;
    const isCommentButton = target.closest('[data-comment-button="true"]');
    const isShiftRangeClick = e.shiftKey && target.closest('[data-diff-line-row="true"]');

    if (!isCommentButton && !isShiftRangeClick) {
      closeEmptyCommentForms(target);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-github-bg-primary">
        <div className="text-github-text-secondary text-base">Loading diff...</div>
      </div>
    );
  }
  if (error) return <NothingToShow title="Error" reason={error} />;
  if (!diffData) return <NothingToShow title="No data" reason="No diff data available" />;

  const isPiped = isPipedDiff(diffData.targetCommitish);
  const allWidgets = diffData.widgets ?? [];
  const lensWidget = allWidgets.find(
    (widget) => widget.type === 'likec4' && /^\s*\/\/\s*lens\s/m.test(widget.source),
  );
  const lensFilePath = lensWidget?.file?.path;
  const diagramViewIds = viewIdsOf(lensWidget?.source);
  const planWidgets = allWidgets.filter(isPlanWidget);
  const reviewWidgets = allWidgets.filter((widget) => !isPlanWidget(widget));
  const threadProps: ThreadProps = {
    showAuthorBadges,
    syntaxTheme: settings.syntaxTheme,
    onRemoveThread: handleRemoveThread,
    onReplyToThread: replyToThread,
    onRemoveMessage: handleRemoveMessage,
    onUpdateMessage: updateMessage,
  };
  const widgetComments: WidgetComments = {
    ...threadProps,
    threadsByFile,
    onAddComment: handleAddComment,
  };

  const threadCard = (thread: CommentThread) => (
    <CommentThreadCard
      key={thread.id}
      thread={thread}
      location={thread.file === WHOLE_REVIEW ? 'Whole change' : undefined}
      {...threadProps}
    />
  );

  const openFile = (path: string) => {
    setMainView('files');
    window.requestAnimationFrame(() => scrollFileIntoDiffContainer(path));
  };

  const lookProps = lookPaneProps({
    submissions: submissions ?? null,
    filesByPath,
    version: diffDataVersion,
    syntaxTheme: settings.syntaxTheme,
  });

  const latestRound = rounds.at(-1);
  const arrivedRound = rounds.find((round) => round.n === arrival.arrived);
  const openInRound = (n: number, item: string) => {
    setAskFocus(item);
    setViewRound(n);
  };

  return (
    <WordHighlightProvider>
      <DiagramViewsContext.Provider value={diagramViewIds}>
        <LookContext.Provider value={openLook}>
          <ThreadFooterContext.Provider value={roundFooter}>
            {viewRound === null && latestRound && (
              <ChangedLines
                files={latestChanges?.files ?? NO_CHANGES}
                addressed={addressed}
                n={latestRound.n}
                contents={split.contents}
                histories={threadHistories}
                syntaxTheme={settings.syntaxTheme}
                onOpen={openInRound}
              />
            )}
            {hasFailedToSave && <SaveFailed onDismiss={() => setHasFailedToSave(false)} />}
            <div className="h-screen flex flex-col" onClickCapture={handleGlobalClick}>
              <ReviewBanner
                repoName={diffData.repoName}
                branch={diffData.branch}
                hue={diffData.hue}
              >
                <RoundSteps
                  rounds={rounds}
                  step={viewRound}
                  onStep={setViewRound}
                  reviewKey={reviewKey}
                />
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  {planWidgets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPlanFocus({ page: 0 })}
                      title="Open the plan"
                      className="flex items-center gap-1.5 rounded-md border border-github-accent bg-github-accent/10 px-2.5 py-1 text-xs font-semibold text-github-accent hover:bg-github-accent/20"
                    >
                      <FileText size={14} />
                      View plan
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(true)}
                    className="rounded p-1.5 text-github-text-secondary hover:text-github-text-primary"
                    title="Settings"
                    aria-label="Settings"
                  >
                    <Settings size={18} />
                  </button>
                </div>
              </ReviewBanner>
              {arrivedRound && (
                <ArrivalCard
                  round={arrivedRound}
                  onOpen={() => setViewRound(arrivedRound.n)}
                  onDismiss={arrival.dismiss}
                />
              )}

              <div className="flex flex-1 overflow-hidden relative">
                <ReviewSidebar
                  isHidden={viewRound !== null}
                  width={sidebarWidth}
                  isResizing={isResizingSidebar}
                  onResizeStart={startSidebarResize}
                  onOpenHelp={() => setIsHelpOpen(true)}
                  files={diffData.files}
                  onScrollToFile={openFile}
                  comments={cardThreads}
                  reviewedFiles={viewedFiles}
                  onToggleReviewed={toggleFileReviewed}
                  onToggleFolderReviewed={toggleFolderReviewed}
                  selectedFileIndex={cursor?.fileIndex ?? null}
                />

                <div className="flex min-w-0 flex-1 flex-col">
                  {viewRound !== null && (
                    <RoundAsks
                      key={viewRound}
                      n={viewRound}
                      threads={normalizedThreads}
                      rounds={rounds}
                      histories={threadHistories}
                      diagramSource={lensWidget?.source}
                      alsoChanged={alsoChanged}
                      syntaxTheme={settings.syntaxTheme}
                      reviewKey={reviewKey}
                      onReply={replyToThread}
                      onRemoveMessage={handleRemoveMessage}
                      renderThread={threadCard}
                      onLineComment={(filePath, line, body, content) =>
                        addThread({
                          filePath,
                          body,
                          side: 'new',
                          line,
                          codeSnapshot: { content },
                        })
                      }
                      focus={askFocus}
                      onFocused={clearAskFocus}
                      onStep={setViewRound}
                      onOpenAsk={openInRound}
                      commitVersion={`${diffDataVersion}:${talk}`}
                    />
                  )}
                  {viewRound === null && (
                    <MainTabs
                      view={activeView}
                      onChange={setMainView}
                      overviewCount={reviewWidgets.length}
                      fileCount={diffData.files.length}
                    >
                      <CodeViewTabs
                        view={codeView.view}
                        isPiped={isPiped}
                        onChange={codeView.setView}
                      />
                      {(noise.hideImports || noise.hidden.length > 0) && (
                        <NoiseFilterButton
                          noise={noise}
                          onHide={(globs) => report(review.setHidden(globs))}
                          ignoreWhitespace={ignoreWhitespace}
                          onIgnoreWhitespaceChange={setIgnoreWhitespace}
                          onDescribe={handleDescribeNoise}
                        />
                      )}
                    </MainTabs>
                  )}
                  {viewRound === null && activeView === 'overview' && (
                    <div className="min-h-0 flex-1">
                      <ReviewOverview
                        widgets={reviewWidgets}
                        files={diffData.files}
                        onOpenFile={openFile}
                        comments={widgetComments}
                      />
                    </div>
                  )}
                  <WholeChange
                    files={diffData.files}
                    renderedFiles={renderedFilePaths}
                    registerFile={registerLazyFileContainer}
                    scrollRef={diffScrollContainerRef}
                    isHidden={viewRound !== null || activeView === 'overview'}
                    hoveredIndexRef={hoveredFileIndexRef}
                    onLoad={ensureFileRendered}
                    renderFile={(file, fileIndex) => (
                      <DiffViewer
                        file={file}
                        threads={cardsByFile.get(file.path) ?? EMPTY_COMMENT_THREADS}
                        {...threadProps}
                        diffMode={diffMode}
                        reviewedFiles={viewedFiles}
                        isChangedSinceViewed={changedSinceViewedFiles.has(file.path)}
                        onToggleReviewed={handleViewedButtonToggle}
                        collapsedFiles={collapsedFiles}
                        onToggleCollapsed={toggleFileCollapsed}
                        onToggleAllCollapsed={toggleAllFilesCollapsed}
                        onAddComment={handleAddComment}
                        baseCommitish={diffData.baseCommitish}
                        targetCommitish={diffData.targetCommitish}
                        cursor={cursor?.fileIndex === fileIndex ? cursor : null}
                        isFocused={cursor?.fileIndex === fileIndex}
                        fileIndex={fileIndex}
                        onLineClick={handleLineClick}
                        commentTrigger={
                          commentTrigger?.fileIndex === fileIndex ? commentTrigger : null
                        }
                        onCommentTriggerHandled={clearCommentTrigger}
                        mergedChunks={chunksOf(file.path)}
                        expandLines={expandLines}
                        expandAllBetweenChunks={expandAllBetweenChunks}
                        prefetchFileContent={prefetchFileContent}
                        isExpandLoading={isExpandLoading}
                        diffVersion={diffDataVersion}
                        wantsWholeFile={!isPiped && codeView.viewOf(file.path) === 'file'}
                        wholeFile={wholeFiles.get(file.path)}
                        wholeFileUnavailableReason={wholeFileUnavailableReason(
                          file,
                          diffData.targetCommitish,
                        )}
                        onToggleWholeFile={codeView.toggleFile}
                      />
                    )}
                  >
                    {wholeChangeNotes.length > 0 && (
                      <section aria-label="On the whole change" className="space-y-3 p-4">
                        {wholeChangeNotes.map(threadCard)}
                      </section>
                    )}
                  </WholeChange>
                </div>

                {lookAt && lookProps && (
                  <LookPane key={`${lookAt.file}:${lookAt.start}`} {...lookProps} />
                )}
                {lensWidget && (viewRound !== null || activeView !== 'overview') && (
                  <Suspense fallback={null}>
                    <CodeLens
                      source={lensWidget.source}
                      scrollRef={diffScrollContainerRef}
                      onComment={
                        lensFilePath
                          ? (line, body) =>
                              handleAddComment({ file: lensFilePath, line, body, side: 'new' })
                          : undefined
                      }
                    />
                  </Suspense>
                )}
              </div>

              <SendBar
                drafts={split.drafts}
                onWholeComment={(body) =>
                  handleAddComment({ file: WHOLE_REVIEW, line: 1, body, side: 'new' })
                }
                onJump={handleJumpToDraft}
                onRemove={handleRemoveMessage}
                onSend={handleSendToAgent}
                looks={openLooks}
                onLook={setLookAt}
                commitVersion={rounds.length === 0 ? `${diffDataVersion}:${talk}` : null}
              />

              {isSettingsOpen && (
                <SettingsModal
                  isOpen={isSettingsOpen}
                  onClose={() => setIsSettingsOpen(false)}
                  settings={settings}
                  onSettingsChange={updateSettings}
                  diffMode={diffMode}
                  onDiffModeChange={changeDiffMode}
                />
              )}

              <HelpModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />

              {planFocus && (
                <PlanModal
                  plans={planWidgets}
                  focus={planFocus}
                  comments={widgetComments}
                  onClose={() => setPlanFocus(null)}
                />
              )}
            </div>
          </ThreadFooterContext.Provider>
        </LookContext.Provider>
      </DiagramViewsContext.Provider>
    </WordHighlightProvider>
  );
}

function NothingToShow({ title, reason }: { title: string; reason: string }) {
  return (
    <div className="flex flex-col items-center justify-center h-screen bg-github-bg-primary text-center gap-2">
      <h2 className="text-github-danger text-2xl mb-2">{title}</h2>
      <p className="text-github-text-secondary text-base">{reason}</p>
    </div>
  );
}

export default App;
