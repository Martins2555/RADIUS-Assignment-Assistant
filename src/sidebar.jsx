import { BackIcon, NewChatIcon, PencilIcon, PinIcon, SearchIcon, TrashIcon } from './icons.jsx'
import { getPalette } from './theme.js'
import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabaseClient'
import { noSelectStyle, useLongPress } from './gestures.js'
import { ilikePattern, snippetsByConversation } from './search.js'
import { styles } from './styles.js'
import { Logo } from './visuals.jsx'
import { askConfirm } from './dialogs.jsx'

function ConversationRow({ conv, isActive, c, onSelect, onLongPress, onOpenMenu, menuOpen, snippet, isRenaming, renameValue, onRenameChange, onRenameCommit }) {
  const longPress = useLongPress((x, y) => onLongPress(x, y, conv))
  const label = conv.title || 'New chat'

  if (isRenaming) {
    return (
      <input
        autoFocus
        aria-label="Rename chat"
        value={renameValue}
        onChange={(e) => onRenameChange(e.target.value)}
        onBlur={onRenameCommit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); onRenameCommit() }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onRenameCommit() }
        }}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: '0.65rem 0.8rem',
          borderRadius: '8px',
          border: `1px solid ${c.accent}`,
          backgroundColor: c.bg,
          color: c.text,
          fontSize: '0.9rem',
          marginBottom: '0.2rem',
          outline: 'none',
        }}
      />
    )
  }

  return (
    <div
      {...longPress}
      onClick={onSelect}
      style={{
        position: 'relative',
        padding: snippet ? '0.7rem 2.4rem 0.7rem 0.8rem' : '0.7rem 2.4rem 0.7rem 0.8rem',
        borderRadius: '8px',
        cursor: 'pointer',
        backgroundColor: isActive ? c.bg : 'transparent',
        color: c.text,
        fontSize: '0.9rem',
        marginBottom: '0.2rem',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        display: 'flex',
        alignItems: 'center',
        gap: '0.4rem',
        ...noSelectStyle,
      }}
    >
      {conv.is_pinned && <PinIcon color={c.accent} filled />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</div>
        {snippet && (
          <div style={{ marginTop: '0.15rem', fontSize: '0.75rem', color: c.subtext, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {snippet}
          </div>
        )}
      </div>
      <button
        type="button"
        aria-label={`Chat menu for ${label}`}
        title={`Options for ${label}`}
        aria-haspopup="menu"
        aria-expanded={!!menuOpen}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          const rect = e.currentTarget.getBoundingClientRect()
          onOpenMenu(rect.left || rect.right, rect.bottom || 0, conv, e.currentTarget)
        }}
        style={{
          position: 'absolute',
          right: '0.3rem',
          top: snippet ? '0.42rem' : '50%',
          transform: snippet ? 'none' : 'translateY(-50%)',
          width: '28px',
          height: '28px',
          borderRadius: '8px',
          border: 'none',
          background: 'transparent',
          color: c.subtext,
          fontSize: '1.15rem',
          fontWeight: 700,
          lineHeight: 1,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'inherit',
        }}
      >
        ⋯
      </button>
    </div>
  )
}

export function Sidebar({ open, onClose, conversations, activeConversationId, onSelectConversation, onNewChat, onOpenSettings, onGoHome, onOpenAbout, onOpenLibrary, onRenameConversation, onDeleteConversation, onTogglePin, onExportChatMarkdown, onExportChatPdf, theme, accentColor, session }) {
  const c = getPalette(theme, accentColor)
  const [rowMenu, setRowMenu] = useState(null)
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [showAllPins, setShowAllPins] = useState(false)
  const [contentMatchIds, setContentMatchIds] = useState(null)
  const [contentSnippets, setContentSnippets] = useState({})
  const [searching, setSearching] = useState(false)
  const menuRef = useRef(null)
  const menuTriggerRef = useRef(null)
  const lastMenuOpenRef = useRef(false)

  useEffect(() => {
    const q = searchQuery.trim()
    if (q.length < 2) {
      setContentMatchIds(null)
      setContentSnippets({})
      setSearching(false)
      return
    }
    setSearching(true)
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const pattern = ilikePattern(q)
        const { data, error } = await supabase
          .from('messages')
          .select('conversation_id, content, created_at')
          .ilike('content', pattern)
          .order('created_at', { ascending: false })
          .limit(200)
        if (cancelled) return
        const rows = error ? [] : (data || [])
        setContentMatchIds(error ? null : new Set(rows.map((r) => r.conversation_id)))
        setContentSnippets(error ? {} : snippetsByConversation(rows, q))
      } catch (e) {
        if (!cancelled) { setContentMatchIds(null); setContentSnippets({}) }
      }
      if (!cancelled) setSearching(false)
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [searchQuery])

  useEffect(() => {
    if (!rowMenu) {
      lastMenuOpenRef.current = false
      return undefined
    }
    lastMenuOpenRef.current = true
    const timer = setTimeout(() => {
      const first = menuRef.current?.querySelector('[role="menuitem"]')
      try { first?.focus() } catch (e) { /* ignore */ }
    }, 20)
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setRowMenu(null)
        const trigger = menuTriggerRef.current
        if (trigger && typeof trigger.focus === 'function') {
          try { trigger.focus() } catch (err) { /* ignore */ }
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [rowMenu])

  if (!open) return null

  const startRename = (conv) => {
    setRenamingId(conv.id)
    setRenameValue(conv.title || '')
    setRowMenu(null)
  }
  const commitRename = () => {
    const title = renameValue.trim()
    if (title && renamingId) onRenameConversation(renamingId, title)
    setRenamingId(null)
  }
  const confirmDelete = async (conv) => {
    setRowMenu(null)
    if (await askConfirm({ title: 'Delete this chat?', message: 'The whole conversation will be removed. This cannot be undone.', confirmText: 'Delete', danger: true })) {
      onDeleteConversation(conv.id)
    }
  }
  const togglePin = (conv) => {
    setRowMenu(null)
    onTogglePin(conv.id, !conv.is_pinned)
  }
  const openMenuAt = (x, y, conv, trigger = null) => {
    menuTriggerRef.current = trigger
    setRowMenu({ x, y, conv })
  }

  const menuTop = rowMenu && typeof window !== 'undefined' ? Math.min(rowMenu.y, window.innerHeight - 150) : rowMenu?.y
  const menuLeft = rowMenu && typeof window !== 'undefined' ? Math.min(rowMenu.x, window.innerWidth - 170) : rowMenu?.x

  const pinnedConvs = conversations.filter((cv) => cv.is_pinned)
  const recentConvs = conversations.filter((cv) => !cv.is_pinned)
  const q = searchQuery.trim().toLowerCase()
  const searchResults = q
    ? conversations.filter((cv) => (cv.title || '').toLowerCase().includes(q) || (contentMatchIds && contentMatchIds.has(cv.id)))
    : []

  const renderRow = (conv) => (
    <ConversationRow
      key={conv.id}
      conv={conv}
      isActive={conv.id === activeConversationId}
      c={c}
      onSelect={() => onSelectConversation(conv)}
      onLongPress={(x, y, conv) => openMenuAt(x, y, conv)}
      onOpenMenu={openMenuAt}
      menuOpen={rowMenu?.conv?.id === conv.id}
      snippet={q ? contentSnippets[conv.id] : undefined}
      isRenaming={renamingId === conv.id}
      renameValue={renameValue}
      onRenameChange={setRenameValue}
      onRenameCommit={commitRename}
    />
  )

  return (
    <>
      <div onClick={onClose} style={styles.sidebarOverlay} />
      <div style={{ ...styles.sidebarPanel, backgroundColor: 'var(--glass-strong)', borderColor: 'var(--glass-border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Logo small />
            <span style={{ fontWeight: 'bold', color: c.text }}>RADIUS</span>
          </div>
          <button onClick={onClose} style={styles.iconBtn} aria-label="Close sidebar"><BackIcon color={c.text} /></button>
        </div>

        <div style={{ padding: '0 0.6rem 0.6rem', borderBottom: `1px solid ${c.border}`, marginBottom: '0.6rem' }}>
          {[
            { key: 'home', label: 'Home', onClick: onGoHome },
            { key: 'assistant', label: 'Assistant', onClick: onNewChat },
            { key: 'library', label: 'Study Library', onClick: onOpenLibrary },
            { key: 'about', label: 'About', onClick: onOpenAbout },
          ].map((item) => (
            <div
              key={item.key}
              role="button"
              tabIndex={0}
              onClick={item.onClick}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.onClick() } }}
              style={{ padding: '0.55rem 0.6rem', borderRadius: '8px', color: c.text, fontSize: '0.9rem', cursor: 'pointer' }}
            >
              {item.label}
            </div>
          ))}
        </div>

        <button onClick={onNewChat} style={{ ...styles.newChatSidebarBtn, borderColor: c.border, color: c.text }}>
          <NewChatIcon color={c.text} />
          New chat
        </button>

        {(onExportChatMarkdown || onExportChatPdf) && (
          <div style={{ display: 'flex', gap: '0.45rem', padding: '0.45rem 1rem 0.65rem', flexWrap: 'wrap' }} aria-label="Export current chat">
            {onExportChatMarkdown && (
              <button
                type="button"
                onClick={() => { onExportChatMarkdown(); onClose() }}
                style={{ ...styles.chipBtn, flex: 1, fontSize: '0.76rem', padding: '0.45rem 0.6rem', borderColor: c.border, color: c.text }}
              >
                Export .md
              </button>
            )}
            {onExportChatPdf && (
              <button
                type="button"
                onClick={() => { onExportChatPdf(); onClose() }}
                style={{ ...styles.chipBtn, flex: 1, fontSize: '0.76rem', padding: '0.45rem 0.6rem', borderColor: c.border, color: c.text }}
              >
                Export PDF
              </button>
            )}
          </div>
        )}

        <div style={{ position: 'relative', margin: '0.7rem 1rem 0' }}>
          <span style={{ position: 'absolute', left: '0.7rem', top: '50%', transform: 'translateY(-50%)', display: 'flex', pointerEvents: 'none' }}>
            <SearchIcon color={c.subtext} />
          </span>
          <input
            type="text"
            aria-label="Search chats"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats"
            style={{ width: '100%', boxSizing: 'border-box', padding: '0.55rem 2rem 0.55rem 2.1rem', borderRadius: '8px', border: `1px solid ${c.border}`, backgroundColor: c.bg, color: c.text, fontSize: '0.88rem', outline: 'none' }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              style={{ position: 'absolute', right: '0.4rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: c.subtext, cursor: 'pointer', fontSize: '0.95rem', padding: '0.2rem 0.4rem' }}
            >
              ✕
            </button>
          )}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '0 0.6rem' }}>
          {q ? (
            <>
              <p style={{ color: c.subtext, fontSize: '0.75rem', margin: '1rem 0.4rem 0.4rem' }}>
                {searching ? 'SEARCHING...' : `RESULTS (${searchResults.length})`}
              </p>
              {!searching && searchResults.length === 0 && (
                <p style={{ color: c.subtext, fontSize: '0.85rem', padding: '0.6rem' }}>No chats match "{searchQuery.trim()}"</p>
              )}
              {searchResults.map(renderRow)}
            </>
          ) : (
            <>
              {pinnedConvs.length > 0 && (
                <>
                  <p style={{ color: c.subtext, fontSize: '0.75rem', margin: '1rem 0.4rem 0.4rem' }}>PINNED</p>
                  {(showAllPins ? pinnedConvs : pinnedConvs.slice(0, 3)).map(renderRow)}
                  {pinnedConvs.length > 3 && (
                    <button type="button" onClick={() => setShowAllPins((v) => !v)} style={{ margin: '0.25rem 0.4rem', padding: '0.35rem 0', border: 0, background: 'none', color: c.accent, fontSize: '.78rem', cursor: 'pointer' }}>
                      {showAllPins ? 'Show fewer pinned chats' : `Show all ${pinnedConvs.length} pinned chats`}
                    </button>
                  )}
                </>
              )}

              <p style={{ color: c.subtext, fontSize: '0.75rem', margin: '1rem 0.4rem 0.4rem' }}>RECENT</p>
              {recentConvs.length === 0 && pinnedConvs.length === 0 && (
                <p style={{ color: c.subtext, fontSize: '0.85rem', padding: '0.6rem' }}>No chats yet</p>
              )}
              {recentConvs.map(renderRow)}
            </>
          )}
        </div>

        <div
          role="button"
          tabIndex={0}
          aria-label={`Open settings (${session.user.email})`}
          onClick={onOpenSettings}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenSettings() } }}
          style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '1rem', borderTop: `1px solid ${c.border}`, cursor: 'pointer' }}
        >
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '50%',
              backgroundColor: c.accent, backgroundImage: c.accentGrad,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: c.accentText,
              fontSize: '0.8rem',
              fontWeight: 'bold',
              flexShrink: 0,
            }}
          >
            {(session.user.email || '?')[0].toUpperCase()}
          </div>
          <span style={{ color: c.text, fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {session.user.email}
          </span>
        </div>
      </div>

      {rowMenu && (
        <>
          <div onClick={() => setRowMenu(null)} style={{ position: 'fixed', inset: 0, zIndex: 65, backgroundColor: 'rgba(0,0,0,0.4)', WebkitBackdropFilter: 'blur(16px)', backdropFilter: 'blur(16px)' }} />
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Options for ${rowMenu.conv.title || 'New chat'}`}
            style={{ ...styles.attachMenu, position: 'fixed', top: menuTop, left: menuLeft, bottom: 'auto', right: 'auto', zIndex: 70, backgroundColor: 'var(--glass-strong)', borderColor: 'var(--glass-border)' }}
          >
            <button
              type="button"
              role="menuitem"
              style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              onClick={() => togglePin(rowMenu.conv)}
            >
              <PinIcon color={c.text} /> {rowMenu.conv.is_pinned ? 'Unpin' : 'Pin'}
            </button>
            <button
              type="button"
              role="menuitem"
              style={{ ...styles.attachMenuItem, color: c.text, background: 'none', border: 'none', textAlign: 'left', width: '100%', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              onClick={() => startRename(rowMenu.conv)}
            >
              <PencilIcon color={c.text} /> Rename
            </button>
            <button
              type="button"
              role="menuitem"
              style={{ ...styles.attachMenuItem, color: '#ef4444', background: 'none', border: 'none', textAlign: 'left', width: '100%', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              onClick={() => confirmDelete(rowMenu.conv)}
            >
              <TrashIcon color="#ef4444" /> Delete
            </button>
          </div>
        </>
      )}
    </>
  )
}
