// Presentational chat screen pieces extracted from Dashboard in App.jsx (item 20).
// Pure JSX composition only: no hooks and no DOM wrapper elements added — ChatScreen
// and ProjectOverlays return fragments, so classes, refs and layout stay identical.
// All state, hooks and handlers live in Dashboard (App.jsx) above its early returns.

import { LockModal, NicknamePrompt } from './modals.jsx'
import { LongPressMenu, MessageBubble } from './chat.jsx'
import { ActionBar, ProjectHome, QuizOverlay, TempCards } from './study.jsx'
import { Sidebar } from './sidebar.jsx'
import { TourOverlay } from './onboarding.jsx'
import { GyroHero } from './motion.jsx'
import { Cube3D } from './visuals.jsx'
import { RecentUploads, UploadsPicker } from './uploads.jsx'
import { MenuIcon, NewChatIcon, PlusIcon, PhotosIcon, FileAttachIcon, CameraIcon, MicIcon, StopIcon, SendIcon, ReplyIcon } from './icons.jsx'
import { HOURLY_LIMIT, TOOLS, TOOL_INFO, TOOL_PLACEHOLDERS } from './constants.js'
import { styles } from './styles.js'

export function ProjectOverlays(props) {
  const { activeProject, c, handleCreateProject, handleDeleteProject, handleDeleteProjectFile, handleGenerateProjectNotes, handleLikelyQuestions, handleNewChat, handlePickUploads, handleQuiz, handleRetryProjectFile, handleSaveQuiz, handleSelectProject, handleSummary, handleUploadProjectFiles, projectError, projectFiles, projectGenerating, projectManagerOpen, projectUploading, projects, quizOverlay, setProjectManagerOpen, setQuizOverlay, setUploadsOpen, toast, uploadsOpen } = props

  return (
    <>
      <QuizOverlay
        quiz={quizOverlay}
        c={c}
        onClose={() => setQuizOverlay(null)}
        onSave={handleSaveQuiz}
        onRetry={() => quizOverlay?.redo?.()}
      />

      {uploadsOpen && <UploadsPicker c={c} onPick={handlePickUploads} onClose={() => setUploadsOpen(false)} />}

      {projectManagerOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, backgroundColor: c.bg, backgroundImage: c.bgGlow, color: c.text, overflowY: 'auto', padding: '1.2rem' }}>
          <ProjectHome
            c={c}
            projects={projects}
            activeProject={activeProject}
            files={projectFiles}
            uploading={projectUploading}
            generating={projectGenerating}
            onGenerate={handleGenerateProjectNotes}
            projectError={projectError}
            onCreate={handleCreateProject}
            onSelect={handleSelectProject}
            onLeave={() => { setProjectManagerOpen(false); handleSelectProject(null); handleNewChat() }}
            onDeleteProject={handleDeleteProject}
            onUpload={handleUploadProjectFiles}
            onRetryFile={handleRetryProjectFile}
            onDeleteFile={handleDeleteProjectFile}
            onSummary={() => handleSummary(true)}
            onQuiz={() => handleQuiz(true)}
            onLikely={handleLikelyQuestions}
            onClose={() => setProjectManagerOpen(false)}
          />
        </div>
      )}

      {toast && (
        <div role="status" aria-live="polite" style={{ position: 'fixed', left: '50%', bottom: '5.5rem', transform: 'translateX(-50%)', zIndex: 120, padding: '0.6rem 1.1rem', borderRadius: '20px', backgroundColor: 'var(--glass-strong)', WebkitBackdropFilter: 'var(--blur)', backdropFilter: 'var(--blur)', border: '1px solid var(--glass-border)', color: c.text, fontSize: '0.85rem', boxShadow: '0 10px 28px rgba(0,0,0,0.35)' }}>
          {toast}
        </div>
      )}
    </>
  )
}

export function ChatComposer(props) {
  const { SpeechRecognitionCtor, abortControllerRef, access, accessBlocked, assignmentText, attachMenuOpen, attachedFiles, bottomBarRef, c, cameraInputRef, enterToSend, filesInputRef, formRef, handleFileChange, handleNewChat, handlePickUploads, handleRemoveFile, handleSaveUpload, handleStopGenerating, handleSubmit, isOnline, listening, loading, photosInputRef, replyTo, savingFile, setAssignmentText, setAttachMenuOpen, setLockOpen, setReplyTo, setTool, setUploadsOpen, textAreaRef, toggleListening, tool, usedThisHour } = props

  return (
      <div ref={bottomBarRef} className="radius-glass-bottom">
        <div className="radius-glass-bottom-bg" />
      {!isOnline && (
        <div role="status" style={{ margin: '0 1rem 0.5rem 1rem', padding: '0.5rem 0.8rem', borderRadius: '12px', border: '1px solid rgba(251,191,36,0.45)', backgroundColor: 'rgba(251,191,36,0.12)', color: c.text, fontSize: '0.8rem', lineHeight: 1.4, textAlign: 'center', flexShrink: 0 }}>
          You are offline — you can keep typing here. Your question and files will be kept and can be sent once you reconnect.
        </div>
      )}
      <div style={{ display: 'flex', gap: '0.4rem', overflowX: 'auto', margin: '0 1rem 0.5rem 1rem', flexShrink: 0 }}>
        {TOOLS.map((t) => (
          <button
            key={t.id}
            onClick={() => { abortControllerRef.current?.abort(); handleNewChat(); setTool(t.id) }}
            style={{ ...styles.modeBtn, flexShrink: 0, whiteSpace: 'nowrap', backgroundColor: tool === t.id ? c.accent : 'transparent', backgroundImage: tool === t.id ? c.accentGrad : 'none', color: tool === t.id ? c.accentText : c.subtext, borderColor: c.border }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {access && access.mode !== 'unlocked' && access.mode !== 'unauthenticated' && (
        <p style={{ margin: '0 1.2rem 0.4rem 1.2rem', fontSize: '0.72rem', textAlign: 'right', color: accessBlocked() ? '#f59e0b' : c.subtext }}>
          {access.mode === 'trial'
            ? `Free access ends in ${Math.max(1, Math.ceil((new Date(access.trial_ends_at) - Date.now()) / 3600000))}h`
            : access.mode === 'grace'
              ? `${access.grace_left} free message${access.grace_left === 1 ? '' : 's'} left`
              : `${access.daily_left} of 2 free messages left today`}
          {!accessBlocked() && (
            <>
              {' · '}
              <span onClick={() => setLockOpen(true)} style={{ cursor: 'pointer', textDecoration: 'underline', fontWeight: 'bold' }}>
                Enter code
              </span>
            </>
          )}
        </p>
      )}
      {accessBlocked() && (
        <div style={{ margin: '0 1rem 0.5rem 1rem', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setLockOpen(true)}
            style={{ width: '100%', padding: '0.75rem 0.9rem', borderRadius: '12px', border: 'none', backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText, fontWeight: 'bold', fontSize: '0.85rem', lineHeight: 1.3, cursor: 'pointer', boxShadow: '0 4px 14px rgba(0,0,0,0.25)' }}
          >
            REQUEST FOR UNLOCK CODE to continue chatting
          </button>
        </div>
      )}

      {usedThisHour !== null && (
        <p style={{ margin: '0 1.2rem 0.4rem 1.2rem', fontSize: '0.72rem', textAlign: 'right', color: usedThisHour >= HOURLY_LIMIT - 3 ? '#f59e0b' : c.subtext }}>
          {usedThisHour >= HOURLY_LIMIT ? 'Hourly limit reached. Try again a bit later.' : `${HOURLY_LIMIT - usedThisHour} of ${HOURLY_LIMIT} requests left this hour`}
        </p>
      )}

      {attachedFiles.length > 0 && (
        <div style={{ margin: '0 1rem 0.6rem 1rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {attachedFiles.map((file, index) => (
            <div key={index} style={{ position: 'relative', width: '70px' }}>
              {file.preview ? (
                <img src={file.preview} alt="attachment preview" style={{ width: '70px', height: '70px', objectFit: 'cover', borderRadius: '10px', border: `1px solid ${c.border}` }} />
              ) : (
                <div style={{ width: '70px', height: '70px', borderRadius: '10px', border: `1px solid ${c.border}`, backgroundColor: c.surface, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '4px', padding: '4px', overflow: 'hidden' }}>
                  <span style={{ fontSize: '0.6rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText }}>
                    {(file.name?.split('.').pop() || 'FILE').toUpperCase().slice(0, 4)}
                  </span>
                  <span style={{ fontSize: '0.6rem', color: c.subtext, textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%' }}>
                    {file.name || 'File'}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() => handleSaveUpload(file)}
                disabled={!!file.savedId || !!savingFile}
                style={{ width: '100%', marginTop: '4px', padding: '2px 0', borderRadius: '999px', border: `1px solid ${file.savedId ? c.accent : c.border}`, background: c.surface, color: file.savedId ? c.accent : c.text, fontSize: '0.66rem', fontWeight: 700, cursor: file.savedId ? 'default' : 'pointer' }}
              >
                {file.savedId ? 'Saved ✓' : savingFile === file ? 'Saving...' : 'Save'}
              </button>
              <button
                onClick={() => handleRemoveFile(index)}
                type="button"
                aria-label={`Remove ${file.name || 'attachment'}`}
                style={{ position: 'absolute', top: '-6px', right: '-6px', width: '20px', height: '20px', borderRadius: '50%', border: 'none', backgroundColor: '#ef4444', color: '#fff', fontSize: '0.7rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {replyTo && (
        <div className="reply-bar" style={{ margin: '0 1rem 0.5rem 1rem', padding: '0.6rem 0.6rem 0.6rem 0.8rem', borderRadius: '18px', border: `1px solid ${c.border}`, backgroundColor: c.surface, boxShadow: '0 10px 28px rgba(0,0,0,0.22)', display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
          <span style={{ alignSelf: 'stretch', width: '4px', borderRadius: '4px', backgroundColor: c.accent, backgroundImage: c.accentGrad, flexShrink: 0 }} />
          <span style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: c.accentSoft, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <ReplyIcon color={c.accent} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: '0.74rem', fontWeight: 700, color: c.accent, margin: 0, letterSpacing: '0.01em' }}>
              Replying to {replyTo.role === 'user' ? 'You' : 'RADIUS'}
            </p>
            <p style={{ fontSize: '0.82rem', color: c.subtext, margin: '2px 0 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {replyTo.preview}
            </p>
          </div>
          <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" style={{ width: '30px', height: '30px', borderRadius: '50%', border: 'none', backgroundColor: c.surfaceAlt, color: c.subtext, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0, padding: 0 }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
          </button>
        </div>
      )}

      <ProjectOverlays {...props} />

      <form ref={formRef} onSubmit={handleSubmit} style={styles.bottomBar}>
        <input ref={photosInputRef} type="file" accept="image/*" multiple onChange={handleFileChange} style={{ display: 'none' }} />
        <input ref={filesInputRef} type="file" accept="application/pdf,image/*,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" multiple onChange={handleFileChange} style={{ display: 'none' }} />
        <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleFileChange} style={{ display: 'none' }} />
        <div style={{ position: 'relative' }}>
          {attachMenuOpen && (
            <div onClick={() => setAttachMenuOpen(false)} style={styles.attachMenuOverlay} />
          )}
          <button type="button" onClick={() => setAttachMenuOpen((v) => !v)} style={styles.attachBtn} aria-label="Attach a photo or file" aria-expanded={attachMenuOpen}>
            <PlusIcon color={c.text} />
          </button>
          {attachMenuOpen && (
            <div style={{ ...styles.attachMenu, backgroundColor: 'var(--glass-strong)', borderColor: 'var(--glass-border)', minWidth: '190px', padding: '0.5rem' }}>
              <button
                type="button"
                style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%' }}
                onClick={() => { setAttachMenuOpen(false); photosInputRef.current?.click() }}
              >
                <span style={{ ...styles.attachMenuIconWrap, backgroundColor: c.bg }}>
                  <PhotosIcon color={c.text} />
                </span>
                Photos
              </button>
              <button
                type="button"
                style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%' }}
                onClick={() => { setAttachMenuOpen(false); filesInputRef.current?.click() }}
              >
                <span style={{ ...styles.attachMenuIconWrap, backgroundColor: c.bg }}>
                  <FileAttachIcon color={c.text} />
                </span>
                Files
              </button>
              <button
                type="button"
                style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%' }}
                onClick={() => { setAttachMenuOpen(false); cameraInputRef.current?.click() }}
              >
                <span style={{ ...styles.attachMenuIconWrap, backgroundColor: c.bg }}>
                  <CameraIcon color={c.text} />
                </span>
                Camera
              </button>
              <button
                type="button"
                style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%' }}
                onClick={() => { setAttachMenuOpen(false); setUploadsOpen(true) }}
              >
                <span style={{ ...styles.attachMenuIconWrap, backgroundColor: c.bg }}>
                  <FileAttachIcon color={c.accent} />
                </span>
                My Uploads
              </button>
              <RecentUploads c={c} onPick={handlePickUploads} />
            </div>
          )}
        </div>
        <textarea
          className="bottom-input"
          ref={textAreaRef}
          rows={1}
          placeholder={listening ? 'Listening...' : TOOL_PLACEHOLDERS[tool]}
          value={assignmentText}
          onChange={(e) => {
            setAssignmentText(e.target.value)
            const el = e.target
            el.style.height = 'auto'
            el.style.height = Math.min(el.scrollHeight, 150) + 'px'
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && enterToSend) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
          style={{ ...styles.bottomInput, color: c.text }}
        />
        {SpeechRecognitionCtor && (
          <button
            type="button"
            onClick={toggleListening}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
            style={{ ...styles.attachBtn, justifyContent: 'center', width: '42px', height: '42px', borderRadius: '50%', flexShrink: 0, backgroundColor: listening ? c.accent : 'transparent', backgroundImage: listening ? c.accentGrad : 'none' }}
          >
            <MicIcon color={listening ? c.accentText : c.text} />
          </button>
        )}
        {loading ? (
          <button
            type="button"
            onClick={handleStopGenerating}
            style={{ ...styles.sendBtn, backgroundColor: c.accent, backgroundImage: c.accentGrad, boxShadow: `0 6px 18px ${c.accentGlow}` }}
            aria-label="Stop generating"
          >
            <StopIcon color={c.accentText} />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!assignmentText.trim() && attachedFiles.length === 0}
            style={{
              ...styles.sendBtn,
              backgroundColor: c.accent, backgroundImage: c.accentGrad,
              boxShadow: `0 6px 18px ${c.accentGlow}`,
              opacity: !assignmentText.trim() && attachedFiles.length === 0 ? 0.4 : 1,
            }}
            aria-label="Send"
          >
            <SendIcon color={c.accentText} />
          </button>
        )}
      </form>
      </div>
  )
}

export function ChatScreen(props) {
  const { accentColor, access, actionPanel, activeConversationId, activeProject, bubbleHandlers, c, conversations, displayName, error, explainOpts, explainParts, fetchAccess, handleCopyText, handleCreateProject, handleDeleteConversation, handleDeleteProject, handleDeleteProjectFile, handleEditMessage, handleExplain, handleExportChatMarkdown, handleExportChatPdf, handleExportPdf, handleGenerateProjectNotes, handleHint, handleLikelyQuestions, handleNewChat, handleQuiz, handleRegen, handleRenameConversation, handleRetry, handleRetryProjectFile, handleSaveNickname, handleSaveTemp, handleSelectProject, handleSolution, handleSummary, handleTogglePin, handleUploadProjectFiles, hintLevel, lastKind, loading, lockOpen, longPressMenu, messages, messagesEndRef, mode, openConversation, projectError, projectFiles, projectGenerating, projectUploading, projects, quizOpts, retryPayload, session, setActionPanel, setExplainOpts, setLockOpen, setLongPressMenu, setMode, setProjectManagerOpen, setQuizOpts, setShowNicknamePrompt, setSidebarOpen, setSubject, setTempCards, setTourOpen, setView, showNicknamePrompt, showToast, sidebarOpen, srAnnouncement, startReply, statusNote, streaming, subject, tempBusy, tempCards, theme, tool, topBarRef, tourOpen } = props

  return (
    <>
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={openConversation}
        onNewChat={handleNewChat}
        onOpenSettings={() => { setSidebarOpen(false); setView('settings') }}
        onGoHome={() => { setSidebarOpen(false); setView('main') }}
        onOpenAbout={() => { setSidebarOpen(false); setView('about') }}
        onOpenLibrary={() => { setSidebarOpen(false); setView('library') }}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onTogglePin={handleTogglePin}
        onExportChatMarkdown={handleExportChatMarkdown}
        onExportChatPdf={handleExportChatPdf}
        theme={theme}
        accentColor={accentColor}
        session={session}
      />

      <LongPressMenu
        menu={longPressMenu}
        onClose={() => setLongPressMenu(null)}
        theme={theme}
        accentColor={accentColor}
        onCopy={handleCopyText}
        onEdit={handleEditMessage}
        onReply={startReply}
      />

      {lockOpen && (
        <LockModal
          theme={theme}
          accentColor={accentColor}
          access={access}
          email={session?.user?.email || ''}
          onClose={() => setLockOpen(false)}
          onRedeemed={() => fetchAccess()}
        />
      )}

      {showNicknamePrompt && (
        <NicknamePrompt
          theme={theme}
          accentColor={accentColor}
          onSave={handleSaveNickname}
          onSkip={() => setShowNicknamePrompt(false)}
        />
      )}

      {tourOpen && (
        <TourOverlay
          open={tourOpen}
          onClose={() => setTourOpen(false)}
          theme={theme}
          accentColor={accentColor}
        />
      )}

      <div ref={topBarRef} className="radius-glass-top">
      <div style={styles.topBar}>
        <button onClick={() => setSidebarOpen(true)} style={styles.iconBtn} aria-label="Open menu"><MenuIcon color={c.text} /></button>
        {tool === 'chat' ? (
          <div style={styles.modeToggle}>
            <button onClick={() => setMode('calculative')} style={{ ...styles.modeBtn, backgroundColor: mode === 'calculative' ? c.accent : 'transparent', backgroundImage: mode === 'calculative' ? c.accentGrad : 'none', color: mode === 'calculative' ? c.accentText : c.subtext, borderColor: c.border }}>Calculative</button>
            <button onClick={() => setMode('non-calculative')} style={{ ...styles.modeBtn, backgroundColor: mode === 'non-calculative' ? c.accent : 'transparent', backgroundImage: mode === 'non-calculative' ? c.accentGrad : 'none', color: mode === 'non-calculative' ? c.accentText : c.subtext, borderColor: c.border }}>Non-Calculative</button>
          </div>
        ) : (
          <div style={styles.modeToggle}>
            <span style={{ ...styles.modeBtn, backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText, borderColor: c.border }}>{tool === 'project' && activeProject ? `Project: ${activeProject.name.length > 16 ? activeProject.name.slice(0, 16) + '...' : activeProject.name}` : (TOOLS.find((t) => t.id === tool) || {}).label}</span>
          </div>
        )}
        <button onClick={handleNewChat} style={styles.iconBtn} aria-label="New chat"><NewChatIcon color={c.text} /></button>
      </div>

      <input
        type="text"
        placeholder="Subject (optional, e.g. Physics)"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        style={{ ...styles.subjectInput, marginTop: '0.3rem', flexShrink: 0, backgroundColor: 'var(--fill)', borderColor: 'var(--glass-border)', color: c.text }}
      />

      </div>

      <div style={styles.messagesArea} aria-busy={loading}>
        <div className="radius-sr-only" role="status" aria-live="polite">{srAnnouncement}</div>
        {tool === 'project' && activeProject && messages.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', margin: '0 0 0.8rem', padding: '0.5rem 0.8rem', borderRadius: '14px', border: `1px solid ${c.border}`, backgroundColor: c.surface, flexShrink: 0 }}>
            <span style={{ fontSize: '0.8rem', color: c.subtext, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Studying from {activeProject.name}</span>
            <button type="button" onClick={() => setProjectManagerOpen(true)} style={{ ...styles.chipBtn, padding: '0.3rem 0.7rem', fontSize: '0.74rem', borderColor: c.border, color: c.text, flexShrink: 0 }}>Manage files</button>
          </div>
        )}
        {messages.length === 0 && !loading && (
          <div key={`${activeConversationId || 'new'}-${tool}`} className="radius-entrance" style={{ textAlign: 'center', margin: 'auto', padding: '0 1.2rem', maxWidth: '420px' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.6rem' }}>
              <GyroHero size={tool === 'chat' ? 170 : 120} />
            </div>
            {tool === 'project' ? (
              <ProjectHome
                c={c}
                projects={projects}
                activeProject={activeProject}
                files={projectFiles}
                uploading={projectUploading}
                generating={projectGenerating}
                onGenerate={handleGenerateProjectNotes}
                projectError={projectError}
                onCreate={handleCreateProject}
                onSelect={handleSelectProject}
                onLeave={() => handleSelectProject(null)}
                onDeleteProject={handleDeleteProject}
                onUpload={handleUploadProjectFiles}
                onRetryFile={handleRetryProjectFile}
                onDeleteFile={handleDeleteProjectFile}
                onSummary={() => handleSummary(true)}
                onQuiz={() => handleQuiz(true)}
                onLikely={handleLikelyQuestions}
              />
            ) : tool === 'chat' || !TOOL_INFO[tool] ? (
              <>
                <p className="radius-display" style={{ fontSize: '1.5rem', fontWeight: 700 }}>Welcome, {displayName}</p>
                <p style={{ color: c.subtext, marginTop: '0.4rem' }}>What assignment are we tackling today?</p>
              </>
            ) : (
              <>
                <p className="radius-display" style={{ fontSize: '1.5rem', fontWeight: 700 }}>{TOOL_INFO[tool].title}</p>
                <p style={{ color: c.subtext, marginTop: '0.4rem' }}>{TOOL_INFO[tool].summary}</p>
                <div style={{ textAlign: 'left', marginTop: '1.2rem', padding: '0.9rem 1rem', borderRadius: '14px', border: `1px solid ${c.border}`, backgroundColor: c.surface }}>
                  <p style={{ fontWeight: 'bold', fontSize: '0.85rem', marginBottom: '0.5rem' }}>How it works</p>
                  {TOOL_INFO[tool].steps.map((step, i) => (
                    <p key={i} style={{ fontSize: '0.85rem', color: c.subtext, marginTop: '0.35rem' }}>{i + 1}. {step}</p>
                  ))}
                </div>
                <p style={{ color: c.subtext, fontSize: '0.8rem', marginTop: '0.9rem' }}>{TOOL_INFO[tool].tip}</p>
              </>
            )}
          </div>
        )}

        {messages.map((m, i) => (
          <div key={m.id} className="radius-entrance">
            <MessageBubble
              id={m.id}
              role={m.role}
              content={m.content}
              theme={theme}
              accentColor={accentColor}
              feedback={m.feedback}
              defaultOpen={!!m.fresh}
              {...bubbleHandlers}
            />
            {!loading && i === messages.length - 1 && m.role === 'assistant' && m.responseType === 'assignment' && ['chat', 'project', 'notes', 'pastq'].includes(tool) && (
              <ActionBar
                c={c}
                canRegen={!lastKind}
                panel={actionPanel}
                setPanel={setActionPanel}
                busy={tempBusy}
                hintLevel={hintLevel}
                explainOpts={explainOpts}
                setExplainOpts={setExplainOpts}
                parts={actionPanel === 'explain' ? explainParts() : []}
                quizOpts={quizOpts}
                setQuizOpts={setQuizOpts}
                onRegen={handleRegen}
                onExplain={handleExplain}
                onHint={handleHint}
                onQuiz={() => handleQuiz(false)}
                onSummary={() => handleSummary(false)}
                onSolution={handleSolution}
              />
            )}
          </div>
        ))}

        <TempCards
          cards={tempCards}
          c={c}
          hintLevel={hintLevel}
          busy={tempBusy}
          onDismiss={(id) => setTempCards((prev) => prev.filter((card) => card.id !== id))}
          onSave={handleSaveTemp}
          onMoreHint={handleHint}
          onSolution={handleSolution}
          onCopy={(t) => { handleCopyText(t); showToast('Copied') }}
          onPdf={handleExportPdf}
          onFlashcards={() => handleQuiz(tool === 'project' && messages.length === 0, { type: 'short', count: 8 })}
        />
        {tempBusy && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: c.subtext, padding: '0.4rem 0' }}>
            <Cube3D size={18} />
            Working on it...
          </div>
        )}
        {loading && !streaming && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: c.subtext, padding: '0.4rem 0' }}>
            <Cube3D size={18} />
            {statusNote || 'Thinking...'}
          </div>
        )}
        {error && <p role="alert" style={{ color: 'var(--warn, #fbbf24)', padding: '0.4rem 0', textAlign: 'center' }}>{error}</p>}
        {retryPayload && !loading && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: '0.6rem' }}>
            <button type="button" onClick={handleRetry} style={{ ...styles.chipBtn, borderColor: c.accent, backgroundColor: c.accent, backgroundImage: c.accentGrad, color: c.accentText, fontWeight: 'bold' }}>
              Retry
            </button>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <ChatComposer {...props} />
    </>
  )
}
