import { state } from './state.js';
import { extractEapmData, buildEapmFinding } from './template-fill.js';
import { VPC_MULTI, buildVpcFinding } from './vpc-fill.js';
import { CONFIG_VARIANTS, configDropdownEntries, extractConfigData, buildConfigFinding, mergeTechnicalLines } from './config-fill.js';
import { linkifyText } from './linkify.js';
import { technicalListHtml } from './report-technical.js';
import { extractSecretData, buildSecretFinding } from './secret-fill.js';
import { showToast, styledConfirm, isValidDataUrl, sanitizeDataUrl, escapeHtml } from './core.js';
import { updateStepper, renderDashboard, pinSectionForTab } from './ui.js';
import { autoSave } from './export.js';
import { t, tFormat, countPhrase, LANG_CHANGE_EVENT } from './i18n.js';
import { enrichFindingsWithAiSummaries } from './wizi.js';
import { ProductsPanel } from './products.js';
import { memorySubscriptionsForSave, memorySubscriptionsForRemove, snapshotMemoryEntries, rollbackMemoryWrites } from './memory-match.js';
import { defaultPriorityForSeverity, followSeverityChange } from './priority-defaults.js';
import { detectDuplicates, updateDuplicatesButtonState } from './duplicates.js';

// Shared batch-delete confirmation (bulk bar button and the actions menu use the same dialog).
function confirmBatchDelete(count) {
  return styledConfirm(tFormat('למחוק {n} ממצאים?', { n: count }), {
    icon: '🗑️', title: t('מחיקת ממצאים'), confirmText: t('מחק'), cancelText: t('ביטול'), danger: true
  });
}

const addBtn        = document.getElementById('btn-add-finding');
const cancelEditBtn = document.getElementById('btn-cancel-edit');
const genBtn        = document.getElementById('btn-generate');
const dlBtn         = document.getElementById('btn-download');
const tableWrapper  = document.getElementById('findings-table-wrapper');
const statusMsg     = document.getElementById('status-msg');
const editState     = document.getElementById('edit-state');
const prioritySelect = document.getElementById('f-priority-select');
const priorityCustom = document.getElementById('f-priority-custom');
const evidenceInput  = document.getElementById('f-evidence');
const exportJsonBtn  = document.getElementById('btn-export-json');

let priorityTouched = false;

      // ── Detail actions menu: viewport-aware placement + auto-close ──
      function positionDetailActionsMenu(btn, menu) {
        var gap = 4, pad = 8;
        menu.style.visibility = 'hidden';
        menu.style.display = 'block';
        var b = btn.getBoundingClientRect();
        var mw = menu.offsetWidth, mh = menu.offsetHeight;
        var vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;

        // Prefer opening toward the left (menu's right edge on the button's right edge); flip right if cut off.
        var left = b.right - mw;
        if (left < pad) left = b.left;
        if (left + mw > vw - pad) left = vw - pad - mw;
        if (left < pad) left = pad;

        // Prefer opening downward; flip upward if cut off by the bottom of the window.
        var top = b.bottom + gap;
        if (top + mh > vh - pad && b.top - gap - mh >= pad) top = b.top - gap - mh;
        if (top + mh > vh - pad) top = Math.max(pad, vh - pad - mh);

        menu.style.left = left + 'px';
        menu.style.top = top + 'px';
        menu.style.visibility = '';
      }

      var _detailMenuAutoCloseBound = false;
      function bindDetailMenuAutoClose() {
        if (_detailMenuAutoCloseBound) return;
        _detailMenuAutoCloseBound = true;
        var close = function() {
          var m = document.getElementById('detail-actions-menu');
          if (m) m.style.display = 'none';
        };
        document.addEventListener('click', close);
        window.addEventListener('resize', close);
        window.addEventListener('scroll', close, true);
        document.addEventListener('keydown', function(e) { if (e.key === 'Escape') close(); });
      }

      // ── Finding Detail Pane ──
      export function showFindingDetail(idx) {
        state.selectedFindingIndex = idx;
        var emptyEl = document.getElementById('findings-detail-empty');
        var contentEl = document.getElementById('findings-detail-content');
        if (!contentEl || !emptyEl) return;

        if (idx === null || !state.findings[idx]) {
          emptyEl.style.display = '';
          contentEl.style.display = 'none';
          state.selectedFindingIndex = null;
          return;
        }

        emptyEl.style.display = 'none';
        contentEl.style.display = '';

        var f = state.findings[idx];
        var sev = state.severityMap[f.severity] || state.severityMap.medium;

        // BL-12: Check for temp-exception status and was-temp-actioned flag
        var isTempExcepted = !!(f.exception && f.exception.source === 'temp_excepted');
        var wasTempActioned = !!(f._wasTempActioned);
        var tempBadge = isTempExcepted ? '<span class="badge-temp-exception">' + escapeHtml(t('⏱ מוחרג זמנית')) + '</span>' : '';
        // BL-23: acknowledged findings (hidden from the report) get a grey badge + banner.
        // Excluded findings (legacy exception) keep their legacy look: no header badge.
        var _isAcked = isAcknowledgedFinding(f);
        var kindBadge = _isAcked
          ? '<span class="badge-acknowledged">' + escapeHtml(t('מאושר — לא יודפס')) + '</span>'
          : '';
        var exclusionBanner = _isAcked
          ? '<div class="acknowledge-banner"><strong>' + escapeHtml(t('מאושר — מוסתר לחלוטין מהדו"ח')) + '</strong>' +
            ((f.exception.reason) ? '<div style="margin-top:6px;">' + escapeHtml(f.exception.reason) + '</div>' : '') + '</div>'
          : '';
        var reminderBanner = wasTempActioned
          ? '<div class="temp-actioned-reminder"><span class="temp-actioned-reminder-icon">⏱</span><span class="temp-actioned-reminder-text">' + escapeHtml(t('הממצא הוחרג זמנית בדו"ח הקודם')) + '</span></div>'
          : '';

        // BL-24: UI-only "matched loosely" banner (screen only; stripped from every export)
        var looseBanner = f._matchedLoosely
          ? '<div class="loose-match-banner" role="status"><span class="loose-match-banner-text"><strong>' + escapeHtml(t('הותאם באופן חלקי — נא לבדוק')) + '</strong> ' +
            escapeHtml(t('ההחרגה שוחזרה מזיכרון המוצר לפי מזהה הכלל, אך כותרת הממצא השתנתה. יש לוודא שהיא עדיין רלוונטית.')) + '</span>' +
            '<button type="button" class="btn btn-secondary btn-sm" id="btn-loose-confirm">' + escapeHtml(t('אשר התאמה')) + '</button></div>'
          : '';

        // Header
        var headerEl = document.getElementById('findings-detail-header');
        headerEl.innerHTML =
          looseBanner +
          reminderBanner +
          exclusionBanner +
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">' +
            '<span class="severity-chip ' + sev.class + '">' + escapeHtml(t(sev.text)) + '</span>' +
            '<span class="detail-actions-wrap">' +
              '<button type="button" class="detail-actions-btn" id="btn-detail-actions" title="' + escapeHtml(t('פעולות')) + '" aria-label="' + escapeHtml(t('פעולות')) + '" aria-haspopup="menu">⋮</button>' +
              '<div class="actions-dropdown actions-dropdown-fixed" id="detail-actions-menu" role="menu" style="display:none;">' +
                '<button class="actions-dropdown-item" id="detail-action-edit">' + escapeHtml(t('✏️ ערוך')) + '</button>' +
                '<button class="actions-dropdown-item" id="detail-action-dup">' + escapeHtml(t('📋 שכפל')) + '</button>' +
                '<button class="actions-dropdown-item" id="detail-action-ai">' + escapeHtml(t('🤖 שיפור AI')) + '</button>' +
                '<button class="actions-dropdown-item" id="detail-action-temp">' + escapeHtml(t('⏱ פעולה זמנית')) + '</button>' +
                '<button class="actions-dropdown-item actions-dropdown-danger" id="detail-action-delete">' + escapeHtml(t('🗑️ מחק')) + '</button>' +
              '</div>' +
            '</span>' +
            '<span class="tag-inline">' + escapeHtml(f.category || 'CSPM') + '</span>' +
            tempBadge +
            kindBadge +
            '<span style="font-size:11px;color:var(--text-muted);font-family:monospace;">' + escapeHtml(f.id || '') + '</span>' +
          '</div>' +
          '<div style="font-size:17px;font-weight:700;color:var(--text-heading);margin-bottom:4px;">' + escapeHtml(f.title || '') + '</div>' +
          '<div style="font-size:12px;color:var(--text-muted);">' +
            (f.owner ? '👤 ' + escapeHtml(f.owner) : '') +
            (f.priority ? ' · ⏱ ' + escapeHtml(f.priority) : '') +
          '</div>';

        var looseConfirmBtn = document.getElementById('btn-loose-confirm');
        if (looseConfirmBtn) {
          looseConfirmBtn.addEventListener('click', function() {
            delete f._matchedLoosely; // BL-24: reviewer confirmed the match
            autoSave();
            renderFindingsTable();
            showFindingDetail(idx);
          });
        }

        // Wire detail actions dropdown
        var detailActionsBtn = document.getElementById('btn-detail-actions');
        var detailActionsMenu = document.getElementById('detail-actions-menu');
        if (detailActionsBtn && detailActionsMenu) {
          bindDetailMenuAutoClose();
          detailActionsBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            if (detailActionsMenu.style.display === 'none') {
              positionDetailActionsMenu(detailActionsBtn, detailActionsMenu);
            } else {
              detailActionsMenu.style.display = 'none';
            }
          });
          document.getElementById('detail-action-edit').addEventListener('click', function() {
            detailActionsMenu.style.display = 'none';
            startEditFinding(state.selectedFindingIndex);
          });
          document.getElementById('detail-action-dup').addEventListener('click', function() {
            detailActionsMenu.style.display = 'none';
            if (state.selectedFindingIndex !== null && state.findings[state.selectedFindingIndex]) {
              var orig = state.findings[state.selectedFindingIndex];
              var dup = JSON.parse(JSON.stringify(orig));
              dup.id = generateNextId(dup.category || 'CSPM');
              state.findings.splice(state.selectedFindingIndex + 1, 0, dup);
              renderFindingsTable();
              showToast(t('שוכפל {a} → {b}').replace('{a}', orig.id).replace('{b}', dup.id), 'success');
            }
          });
          document.getElementById('detail-action-ai').addEventListener('click', function() {
            detailActionsMenu.style.display = 'none';
            if (state.selectedFindingIndex !== null && state.findings[state.selectedFindingIndex]) {
              enrichFindingsWithAiSummaries([state.findings[state.selectedFindingIndex]]);
            }
          });
          document.getElementById('detail-action-delete').addEventListener('click', function() {
            detailActionsMenu.style.display = 'none';
            document.getElementById('btn-detail-delete').click();
          });
          document.getElementById('detail-action-temp').addEventListener('click', function() {
            detailActionsMenu.style.display = 'none';
            if (blockTempActionIfAcknowledged(state.findings[state.selectedFindingIndex])) return;
            // Dispatch custom event to open temp action modal — ui.js will handle it
            var evt = new CustomEvent('openTempActionModal', { detail: { findingIndex: state.selectedFindingIndex } });
            document.dispatchEvent(evt);
          });
        }

        // Render active tab content
        renderDetailTab();

        // Highlight active list item
        document.querySelectorAll('.finding-list-item').forEach(function(el) {
          el.classList.toggle('active', parseInt(el.getAttribute('data-idx')) === idx);
        });
        // Also highlight table rows
        if (tableWrapper) {
          tableWrapper.querySelectorAll('tr[data-idx]').forEach(function(row) {
            row.classList.toggle('active-row', parseInt(row.getAttribute('data-idx')) === idx);
          });
        }

        // Sync exception button label/style to current finding
        syncDismissalButtons(f);
        // Close the inline dialog when switching findings
        var _excDlg = document.getElementById('detail-exception-dialog');
        if (_excDlg) _excDlg.style.display = 'none';
      }

      export function renderDetailTab() {
        var bodyEl = document.getElementById('findings-detail-body');
        if (!bodyEl || state.selectedFindingIndex === null) return;
        var f = state.findings[state.selectedFindingIndex];
        if (!f) return;

        var content = '';
        if (state.activeDetailTab === 'description') {
          content = f.description || t('אין תיאור');
        } else if (state.activeDetailTab === 'impact') {
          content = f.impact || t('אין השפעה מוגדרת');
        } else if (state.activeDetailTab === 'technical') {
          content = Array.isArray(f.technical) ? f.technical.join('\n') : (f.technical || t('אין פרטים טכניים'));
        } else if (state.activeDetailTab === 'recs') {
          content = Array.isArray(f.recs) ? f.recs.join('\n') : (f.recs || t('אין המלצות'));
        } else if (state.activeDetailTab === 'policies') {
          content = Array.isArray(f.policies) && f.policies.length ? f.policies.join('\n') : t('אין תקנים');
        } else if (state.activeDetailTab === 'exception') {
          var isExc = !!(f.exception && f.exception.active);
          var reason = (f.exception && f.exception.reason) || '';
          var isAck = isAcknowledgedFinding(f);
          var kindLabel = isAck ? '<span class="badge-acknowledged" style="font-size:12px;padding:3px 10px;">' + escapeHtml(t('מאושר — מוסתר לחלוטין מהדו"ח')) + '</span>'
                                : '<span class="badge-exception" style="font-size:12px;padding:3px 10px;">' + escapeHtml(t('⚠ מוחרג')) + '</span>';
          bodyEl.innerHTML = isExc
            ? '<div class="' + (isAck ? 'acknowledge-banner' : 'exception-banner') + '">' + kindLabel +
              (reason ? '<div style="margin-top:8px;font-size:13px;color:var(--text);">' + escapeHtml(reason) + '</div>' : '<div style="margin-top:6px;color:var(--text-muted);font-size:12px;">' + escapeHtml(t('לא הוזנה סיבה.')) + '</div>') +
              '</div>'
            : '<div class="detail-content-block" style="color:var(--text-muted);">' + escapeHtml(t('ממצא זה אינו מוחרג או מאושר.')) + '</div>';
          return;
        } else if (state.activeDetailTab === 'notes') {
          var notes = Array.isArray(f.notes) ? f.notes : (f.notes = []);
          var notesHtml = '<div class="detail-notes-container"><div class="detail-notes-messages" id="detail-notes-messages">';
          if (!notes.length) {
            notesHtml += '<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:20px 0;">' + escapeHtml(t('אין הערות עדיין')) + '</div>';
          } else {
            notes.forEach(function(n, i) {
              notesHtml += '<div class="detail-note-msg">' +
                '<span class="note-delete" data-note-idx="' + i + '" title="' + escapeHtml(t('מחק')) + '">✕</span>' +
                escapeHtml(n.text || '') +
                '<span class="note-time">' + escapeHtml(n.time || '') + '</span>' +
                '</div>';
            });
          }
          notesHtml += '</div><div class="detail-notes-input">' +
            '<input type="text" id="detail-note-input" placeholder="' + escapeHtml(t('הוסף הערה...')) + '" dir="rtl">' +
            '<button id="btn-add-note">' + escapeHtml(t('שלח')) + '</button>' +
            '</div></div>';
          bodyEl.innerHTML = notesHtml;

          var msgEl = document.getElementById('detail-notes-messages');
          if (msgEl) msgEl.scrollTop = msgEl.scrollHeight;

          bodyEl.querySelectorAll('.note-delete').forEach(function(btn) {
            btn.addEventListener('click', function() {
              var idx = parseInt(btn.getAttribute('data-note-idx'));
              if (!isNaN(idx)) {
                f.notes.splice(idx, 1);
                renderDetailTab();
                autoSave();
              }
            });
          });

          function addNote() {
            var noteInput = document.getElementById('detail-note-input');
            var text = noteInput ? noteInput.value.trim() : '';
            if (!text) return;
            if (!Array.isArray(f.notes)) f.notes = [];
            var now = new Date();
            var timeStr = now.toLocaleDateString('he-IL') + ' ' + now.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
            f.notes.push({ text: text, time: timeStr });
            renderDetailTab();
            autoSave();
          }

          var addBtn = document.getElementById('btn-add-note');
          var noteInput = document.getElementById('detail-note-input');
          if (addBtn) addBtn.addEventListener('click', addNote);
          if (noteInput) noteInput.addEventListener('keydown', function(e) { if (e.key === 'Enter') addNote(); });
          return;
        }

        // Read-only view: escaped first, then http(s) URLs and markdown links become clickable (linkify.js)
        bodyEl.innerHTML = '<div class="detail-content-block">' + linkifyText(content, { mode: 'app' }) + '</div>';
      }

      // Wire detail tabs — ARIA APG roving-tabindex pattern (RTL: ArrowLeft→next, ArrowRight→prev)
      var tabs = Array.from(document.querySelectorAll('.findings-detail-tab'));

      function activateDetailTab(tab) {
        tabs.forEach(function(t) {
          t.classList.remove('active');
          t.setAttribute('aria-selected', 'false');
          t.setAttribute('tabindex', '-1');
        });
        tab.classList.add('active');
        tab.setAttribute('aria-selected', 'true');
        tab.setAttribute('tabindex', '0');
        document.getElementById('findings-detail-body').setAttribute('aria-labelledby', tab.id);
        state.activeDetailTab = tab.getAttribute('data-detail-tab');
        renderDetailTab();
      }

      tabs.forEach(function(tab) {
        tab.addEventListener('click', function() {
          activateDetailTab(tab);
        });
      });

      // Keyboard navigation — RTL reverses arrow direction per ARIA APG
      tabs.forEach(function(tab, i) {
        tab.addEventListener('keydown', function(e) {
          var next = -1;
          if (e.key === 'ArrowLeft') {
            // RTL: ArrowLeft moves to the next tab (index + 1)
            next = (i + 1) % tabs.length;
          } else if (e.key === 'ArrowRight') {
            // RTL: ArrowRight moves to the previous tab (index - 1)
            next = (i - 1 + tabs.length) % tabs.length;
          } else if (e.key === 'Home') {
            next = 0;
          } else if (e.key === 'End') {
            next = tabs.length - 1;
          }
          if (next !== -1) {
            e.preventDefault();
            tabs[next].focus();
            activateDetailTab(tabs[next]);
          }
        });
      });

      // BL-23: an exception is either 'exclude' (default/absent kind = legacy exception, stays in the
      // report with a banner) or 'acknowledge' (hidden entirely from the report and the risk score).
      export function isAcknowledgedFinding(f) {
        return !!(f && f.exception && f.exception.active && f.exception.kind === 'acknowledge');
      }

      // BL-23 (W2): a temporary action would overwrite the exception (dropping kind 'acknowledge' and
      // un-hiding the finding). Block it for acknowledged findings; returns true when blocked.
      function blockTempActionIfAcknowledged(f) {
        if (!isAcknowledgedFinding(f)) return false;
        showToast(t('לא ניתן להחיל פעולה זמנית על ממצא מאושר. בטל את האישור תחילה.'), 'warning');
        return true;
      }

      // Product Memory helpers — fire-and-forget, only for Wiz-sourced findings
      export function saveToProductMemory(f, source, reason) {
        if (!f || !f.title) return;
        var subs = memorySubscriptionsForSave(f); // BL-31: one entry per contributing subscription
        if (!subs.length) return;
        var product = ProductsPanel && ProductsPanel.selectedProduct;
        if (!product || !product.id) return;
        subs.forEach(function(sub) {
          fetch('/api/products/' + encodeURIComponent(product.id) + '/memory/entry', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // BL-24: rule_key (stable id) travels with every entry so the next scan can match by rule
            body: JSON.stringify({ subscription: sub, title: f.title, reason: reason || '', source: source || 'excepted', rule_key: f._ruleKey || undefined })
          }).catch(function() {});
        });
      }

      export function removeFromProductMemory(f) {
        if (!f || !f.title) return;
        var subs = memorySubscriptionsForRemove(f);
        if (!subs.length) return;
        var product = ProductsPanel && ProductsPanel.selectedProduct;
        if (!product || !product.id) return;
        subs.forEach(function(sub) {
          fetch('/api/products/' + encodeURIComponent(product.id) + '/memory/entry', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            // BL-24: rule_key also clears entries stored under an older title of the same rule
            body: JSON.stringify({ subscription: sub, title: f.title, rule_key: f._ruleKey || undefined, clear_siblings: f._pipelineScan === true ? true : undefined }) // BL-31: pipeline fan-out only
          }).catch(function() {});
        });
      }

      // Wire detail footer buttons
      var btnDetailPrev = document.getElementById('btn-detail-prev');
      var btnDetailNext = document.getElementById('btn-detail-next');
      var btnDetailEdit = document.getElementById('btn-detail-edit');
      var btnDetailDelete = document.getElementById('btn-detail-delete');

      // Resizable list pane
      (function() {
        var handle = document.getElementById('findings-resize-handle');
        var listPane = document.querySelector('.findings-list-pane');
        if (!handle || !listPane) return;
        var startX, startWidth;

        handle.addEventListener('mousedown', function(e) {
          e.preventDefault();
          startX = e.clientX;
          startWidth = listPane.offsetWidth;
          handle.classList.add('dragging');
          document.body.style.cursor = 'col-resize';
          document.body.style.userSelect = 'none';

          function onMove(e) {
            // RTL: moving mouse left = wider, moving right = narrower
            var diff = startX - e.clientX;
            var newWidth = Math.max(480, Math.min(800, startWidth + diff));
            listPane.style.width = newWidth + 'px';
          }

          function onUp() {
            handle.classList.remove('dragging');
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
          }

          document.addEventListener('mousemove', onMove);
          document.addEventListener('mouseup', onUp);
        });
      })();

      if (btnDetailNext) btnDetailNext.addEventListener('click', function() {
        if (state.selectedFindingIndex !== null && state.selectedFindingIndex < state.findings.length - 1) {
          showFindingDetail(state.selectedFindingIndex + 1);
        }
      });
      if (btnDetailPrev) btnDetailPrev.addEventListener('click', function() {
        if (state.selectedFindingIndex !== null && state.selectedFindingIndex > 0) {
          showFindingDetail(state.selectedFindingIndex - 1);
        }
      });
      if (btnDetailEdit) btnDetailEdit.addEventListener('click', function() {
        if (state.selectedFindingIndex !== null) startEditFinding(state.selectedFindingIndex);
      });
      if (btnDetailDelete) btnDetailDelete.addEventListener('click', function() {
        if (state.selectedFindingIndex !== null) removeFinding(state.findings[state.selectedFindingIndex], true);
      });

      // ── Fullscreen toggle (#btn-detail-expand) ──
      var btnDetailExpand = document.getElementById('btn-detail-expand');
      var findingsDetailPane = document.getElementById('findings-detail-pane');

      if (btnDetailExpand && findingsDetailPane) {
        btnDetailExpand.addEventListener('click', function() {
          if (!document.fullscreenElement) {
            findingsDetailPane.requestFullscreen().catch(function(err) {
              console.warn('בקשת מסך מלא נכשלה:', err);
            });
          } else {
            document.exitFullscreen().catch(function(err) {
              console.warn('יציאה ממסך מלא נכשלה:', err);
            });
          }
        });

        document.addEventListener('fullscreenchange', function() {
          if (document.fullscreenElement) {
            btnDetailExpand.setAttribute('data-i18n-title', 'צמצם');
            btnDetailExpand.title = t('צמצם');
            btnDetailExpand.setAttribute('data-i18n', '✕ צמצם');
            btnDetailExpand.textContent = t('✕ צמצם');
          } else {
            btnDetailExpand.setAttribute('data-i18n-title', 'הרחב');
            btnDetailExpand.title = t('הרחב');
            btnDetailExpand.setAttribute('data-i18n', '⛶ הרחב');
            btnDetailExpand.textContent = t('⛶ הרחב');
          }
        });
      }

      // ── Copy to clipboard (#btn-detail-copy) ──
      var btnDetailCopy = document.getElementById('btn-detail-copy');

      if (btnDetailCopy) {
        btnDetailCopy.addEventListener('click', function() {
          // Guard: no finding selected
          if (state.selectedFindingIndex === null || !state.findings[state.selectedFindingIndex]) return;

          var f = state.findings[state.selectedFindingIndex];
          var text =
            'מזהה: ' + (f.id || '') + '\n' +
            'כותרת: ' + (f.title || '') + '\n' +
            'חומרה: ' + (f.severity || '') + '\n' +
            'קטגוריה: ' + (f.category || '') + '\n' +
            'תיאור: ' + (Array.isArray(f.description) ? f.description.join(' ') : (f.description || '')) + '\n' +
            'השפעה: ' + (f.impact || '') + '\n' +
            'המלצות: ' + (Array.isArray(f.recs) ? f.recs.join('; ') : (f.recs || ''));

          if (!navigator.clipboard) {
            showToast(t('שגיאה בהעתקה'), 'error');
            return;
          }

          navigator.clipboard.writeText(text)
            .then(function() {
              showToast(t('ממצא הועתק ללוח'), 'success');
            })
            .catch(function() {
              showToast(t('שגיאה בהעתקה'), 'error');
            });
        });
      }

      // ── Temporary action (footer button — same modal as the ⋮ menu item) ──
      var btnDetailTemp = document.getElementById('btn-detail-temp');
      if (btnDetailTemp) {
        btnDetailTemp.addEventListener('click', function() {
          if (state.selectedFindingIndex === null || !state.findings[state.selectedFindingIndex]) return;
          if (blockTempActionIfAcknowledged(state.findings[state.selectedFindingIndex])) return;
          document.dispatchEvent(new CustomEvent('openTempActionModal', { detail: { findingIndex: state.selectedFindingIndex } }));
        });
      }

      // ── Add filter rule shortcut (opens the dialog in rule-dialog.js) ──
      var btnDetailAddRule = document.getElementById('btn-detail-add-rule');
      if (btnDetailAddRule) {
        btnDetailAddRule.addEventListener('click', function() {
          if (state.selectedFindingIndex === null || !state.findings[state.selectedFindingIndex]) return;
          document.dispatchEvent(new CustomEvent('openAddRuleDialog', { detail: { findingIndex: state.selectedFindingIndex } }));
        });
      }

      // ── Exception toggle (BL-23: acknowledge vs exclude) ──
      var btnDetailException = document.getElementById('btn-detail-exception');
      var btnDetailAcknowledge = document.getElementById('btn-detail-acknowledge');
      var detailExceptionDialog = document.getElementById('detail-exception-dialog');
      var btnExceptionConfirm = document.getElementById('btn-exception-confirm');
      var btnExceptionCancel = document.getElementById('btn-exception-cancel');
      var pendingDismissalKind = 'exclude';
      var dismissalInvoker = null;

      // Close the reason dialog and put focus somewhere visible: the invoking control if it is still
      // rendered, else the "עוד" toggle, else the selected finding row. Never leaves focus on body.
      function closeReasonDialog(returnFocus) {
        if (detailExceptionDialog) detailExceptionDialog.style.display = 'none';
        var inv = dismissalInvoker;
        dismissalInvoker = null;
        if (!returnFocus) return;
        var isShown = function(el) { return el && document.body.contains(el) && el.getClientRects().length > 0; };
        var toggle = document.getElementById('btn-footer-overflow');
        // Rows are tr[data-idx] and the selected one carries .active-row (not .finding-list-item.active, which
        // never matches in the table view). Table rows are not focusable by default, so give it tabindex -1.
        var row = document.querySelector('tr[data-idx].active-row');
        var target = isShown(inv) ? inv : (isShown(toggle) ? toggle : row);
        if (target === row && row && !row.hasAttribute('tabindex')) row.setAttribute('tabindex', '-1');
        if (target && target.focus) target.focus();
      }

      // Label / class of both dismissal buttons follows the selected finding's state.
      function syncDismissalButtons(f) {
        var ack = document.getElementById('btn-detail-acknowledge');
        var exc = document.getElementById('btn-detail-exception');
        var active = !!(f && f.exception && f.exception.active);
        var acked = isAcknowledgedFinding(f);
        var tmp = document.getElementById('btn-detail-temp');
        if (tmp) {
          if (acked) tmp.setAttribute('aria-disabled', 'true');
          else tmp.removeAttribute('aria-disabled');
        }
        if (ack) {
          var ackKey = acked ? '✓ בטל אישור' : '✓ אשר והסתר';
          ack.setAttribute('data-i18n', ackKey); // a later language toggle re-translates from this key
          ack.textContent = t(ackKey);
          ack.className = 'btn btn-sm ' + (acked ? 'btn-acknowledge-active' : 'btn-acknowledge');
        }
        if (exc) {
          var excOn = active && !acked;
          var excKey = excOn ? '✓ בטל החרגה' : '⚠ החרג';
          exc.setAttribute('data-i18n', excKey);
          exc.textContent = t(excKey);
          exc.className = 'btn btn-sm ' + (excOn ? 'btn-exception-active' : 'btn-exception');
        }
      }

      function refreshAfterDismissalChange() {
        showFindingDetail(state.selectedFindingIndex); // header badges / banner must follow state
        renderFindingsTable();
        autoSave();
      }

      function handleDismissalClick(kind) {
        if (state.selectedFindingIndex === null || !state.findings[state.selectedFindingIndex]) return;
        var f = state.findings[state.selectedFindingIndex];
        var active = !!(f.exception && f.exception.active);
        var curKind = isAcknowledgedFinding(f) ? 'acknowledge' : 'exclude';
        var wantKind = kind === 'acknowledge' ? 'acknowledge' : 'exclude';
        if (active && curKind === wantKind) {
          // Same button again: immediately toggle off
          removeFromProductMemory(f);
          f.exception = { active: false, reason: '' };
          delete f._matchedLoosely; // BL-24
          if (detailExceptionDialog) detailExceptionDialog.style.display = 'none';
          refreshAfterDismissalChange();
          showToast(t(wantKind === 'acknowledge' ? 'האישור בוטל' : 'ההחרגה בוטלה'), 'info');
        } else if (active) {
          // Other button while dismissed: switch kind, keeping the reason
          var keptReason = f.exception.reason || '';
          f.exception = { active: true, reason: keptReason };
          if (wantKind === 'acknowledge') f.exception.kind = 'acknowledge';
          saveToProductMemory(f, wantKind === 'acknowledge' ? 'acknowledged' : 'excepted', keptReason);
          if (detailExceptionDialog) detailExceptionDialog.style.display = 'none';
          refreshAfterDismissalChange();
          showToast(t(wantKind === 'acknowledge' ? 'הממצא אושר והוסתר מהדו"ח' : 'הממצא סומן כמוחרג'), 'success');
        } else {
          // Not dismissed: show reason dialog, pre-fill if re-dismissing
          pendingDismissalKind = wantKind;
          var inp = document.getElementById('detail-exception-reason-input');
          if (inp) inp.value = (f.exception && f.exception.reason) || '';
          if (detailExceptionDialog) detailExceptionDialog.style.display = '';
          // Focus the textarea synchronously: the menu's document-level click handler (ui.js) runs after
          // this and only returns focus to the toggle if focus is still inside the menu.
          dismissalInvoker = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
          if (inp) inp.focus();
        }
      }

      if (btnDetailException) {
        btnDetailException.addEventListener('click', function() { handleDismissalClick('exclude'); });
      }
      if (btnDetailAcknowledge) {
        btnDetailAcknowledge.addEventListener('click', function() { handleDismissalClick('acknowledge'); });
      }

      if (btnExceptionConfirm) {
        btnExceptionConfirm.addEventListener('click', function() {
          if (state.selectedFindingIndex === null || !state.findings[state.selectedFindingIndex]) return;
          var inp = document.getElementById('detail-exception-reason-input');
          var reason = inp ? inp.value.trim() : '';
          var isAck = pendingDismissalKind === 'acknowledge';
          var target = state.findings[state.selectedFindingIndex];
          target.exception = { active: true, reason: reason };
          if (isAck) target.exception.kind = 'acknowledge';
          delete target._wasTempActioned; // BL-12: reminder is stale after a new action
          delete target._tempActionReason;
          delete target._matchedLoosely; // BL-24: an explicit user action settles the loose match
          saveToProductMemory(target, isAck ? 'acknowledged' : 'excepted', reason);
          refreshAfterDismissalChange(); // also clears reminder banner / temp badge
          closeReasonDialog(true);
          showToast(t(isAck ? 'הממצא אושר והוסתר מהדו"ח' : 'הממצא סומן כמוחרג'), 'success');
        });
      }

      if (btnExceptionCancel) {
        btnExceptionCancel.addEventListener('click', function() {
          closeReasonDialog(true);
        });
      }
      if (detailExceptionDialog) {
        detailExceptionDialog.addEventListener('keydown', function(e) {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeReasonDialog(true); }
        });
        // Escape also closes the dialog when focus is elsewhere on the page (e.g. user clicked away).
        // Focus is only moved if it was lost (on body); otherwise it stays where the user put it.
        document.addEventListener('keydown', function(e) {
          if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
          if (detailExceptionDialog.style.display === 'none') return;
          closeReasonDialog(!document.activeElement || document.activeElement === document.body);
        });
      }

      // ── Tab navigation ──
      // Header title for a tab, in the current UI language (also used on a live language switch)
      function contentTitleFor(tabId) {
        var titles = {
          'tab-dashboard': t('לוח בקרה'),
          'tab-report-details': t('פרטי דו"ח'),
          'tab-findings-list': t('ממצאים'),
          'tab-finding-form': t('הוספת / עריכת ממצא'),
          'tab-export': t('קבצים ודוחות'),
          'tab-cloud-manager': t('קבצי שרת'),
          'tab-wizi': 'Wiz Import',
          'tab-products': t('מוצרים'),
          'tab-pipeline': t('לוח סריקות'),
          'tab-exceptions': t('רשימת חריגות'),
          'tab-exclude-rules': t('רשימת סינון ממצאים')
        };
        return titles[tabId] || '';
      }

      export function switchToTab(tabId) {
        document.querySelectorAll('.sidebar-item').forEach(function(btn) {
          btn.classList.remove('active');
          btn.setAttribute('aria-selected', 'false');
        });
        document.querySelectorAll('.tab-panel').forEach(function(panel) {
          panel.classList.remove('active');
        });
        var tab = document.getElementById(tabId);
        if (tab) {
          tab.classList.add('active');
          tab.setAttribute('aria-selected', 'true');
          var panelId = tab.getAttribute('aria-controls');
          var panel = document.getElementById(panelId);
          if (panel) panel.classList.add('active');
        }
        // Update content title
        var titleEl = document.getElementById('content-title');
        if (titleEl && contentTitleFor(tabId)) titleEl.textContent = contentTitleFor(tabId);
        if (tabId === 'tab-dashboard') renderDashboard();
        // Keep accordion in sync for programmatic navigation (brand click, "show all", etc.)
        pinSectionForTab(tabId);
        try { localStorage.setItem('cspm_active_tab', tabId); } catch(e) {}
        updateStepper();
      }

      // Restore last active tab; default to tab-pipeline when no saved state
      (function() {
        var saved = localStorage.getItem('cspm_active_tab');
        var tabId = (saved && document.getElementById(saved)) ? saved : 'tab-pipeline';
        switchToTab(tabId);
      })();

      document.querySelectorAll('.sidebar-item').forEach(function(btn) {
        btn.addEventListener('click', function() {
          switchToTab(btn.id);
        });
      });

      // Dashboard "show all" link
      var dashShowAll = document.getElementById('dashboard-show-all');
      if (dashShowAll) {
        dashShowAll.addEventListener('click', function(e) {
          e.preventDefault();
          switchToTab('tab-findings-list');
        });
      }

      // Add finding nav button
      var btnAddFindingNav = document.getElementById('btn-add-finding-nav');
      if (btnAddFindingNav) {
        btnAddFindingNav.addEventListener('click', function() {
          switchToTab('tab-finding-form');
        });
      }

      // Sidebar brand click → dashboard
      var sidebarBrand = document.getElementById('sidebar-brand-link');
      if (sidebarBrand) {
        sidebarBrand.addEventListener('click', function() {
          switchToTab('tab-dashboard');
        });
      }

      // Render dashboard on initial load
      renderDashboard();

      // ממיר מחרוזת תאריך בפורמט DD/MM/YYYY לאובייקט Date
      export function parseReportDate(str) {
        if (!str || typeof str !== 'string') return null;
        const parts = str.split(/[.\-\/]/).map(Number);
        if (parts.length !== 3) return null;
        const [day, month, year] = parts;
        if (!day || !month || !year || isNaN(day) || isNaN(month) || isNaN(year)) return null;
        if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900 || year > 2100) return null;
        const d = new Date(year, month - 1, day);
        // בדיקת sanity בסיסית
        if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
          return null;
        }
        return d;
      }

      // פורמט חזרה ל-DD/MM/YYYY
      export function formatDate(d) {
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        return `${day}/${month}/${year}`;
      }

      // כמה ימים להוסיף לפי עדיפות הטיפול
      export function getDaysForPriority(priority) {
        switch (priority) {
          case 'מיידי (0–7 ימים)':       return 7;
          case 'גבוהה (עד 30 ימים)':     return 30;
          case 'בינונית (30–60 ימים)':   return 60;
          case 'נמוכה (60–120 ימים)':    return 120;
          case 'למעקב':                  return 180;  // או 0 אם אתה לא רוצה יעד
          default:                        return null; // custom / לא צוין
        }
      }

      // מחזיר תאריך יעד סגירה לפי תאריך דו"ח + עדיפות
      export function calcDueDate(reportDateStr, priority) {
        const base = parseReportDate(reportDateStr);
        const days = getDaysForPriority(priority);
        if (!base || !days) return '';
        const d = new Date(base.getTime());
        d.setDate(d.getDate() + days);
        return formatDate(d);
      }

      // מייצר מזהה עוגן בטוח ל-HTML עבור ממצא
      export function makeFindingAnchorId(id) {
        const safe = (id || '')
          .toString()
          .trim()
          .replace(/\s+/g, '-')      // רווחים -> מקף
          .replace(/[^\w\-]+/g, ''); // להסיר תווים לא חוקיים לאנקור
        return 'finding-' + (safe || 'no-id');
      }

      export function splitLines(value) {
        const s = (value || '').toString()
          .replace(/\\n/g, '\n')     // הופך "\n" מילולי לשבירת שורה
          .replace(/\r\n/g, '\n');  // Windows newlines
        return s.split('\n').map(l => l.trim()).filter(Boolean);
      }

      // --- Category definitions ---
      export var categoryMap = {
        'CSPM': 'Cloud Configuration',
        'KSPM': 'Kubernetes',
        'DSPM': 'Data Security',
        'VULN': 'Vulnerability',
        'NEXP': 'Network Exposure',
        'EAPM': 'Excessive Access',
        'HSPM': 'Host Configuration',
        'SECR': 'Secrets',
        'EOLM': 'End of Life'
      };

      // --- Finding templates ---
      export var findingTemplates = [
        { category: 'CSPM', title: 'S3 Bucket ציבורי עם נתונים רגישים', severity: 'critical', description: 'זוהה S3 Bucket עם הרשאות גישה ציבוריות המכיל נתונים רגישים.', impact: 'חשיפת נתונים רגישים לגורמים לא מורשים, סיכון לדליפת מידע ופגיעה רגולטורית.', recs: 'לבטל גישה ציבורית ל-Bucket\nלהפעיל הצפנה Server-Side (SSE-S3/SSE-KMS)\nלהגדיר Bucket Policy מגביל\nלהפעיל S3 Block Public Access' },
        { category: 'CSPM', title: 'Security Group פתוח לכל העולם (0.0.0.0/0)', severity: 'high', description: 'זוהה Security Group המאפשר תעבורה נכנסת מכל כתובת IP.', impact: 'חשיפת שירותים פנימיים לתקיפות מהאינטרנט, סיכון לגישה לא מורשית.', recs: 'להגביל את ה-Security Group לטווחי IP ספציפיים\nלהסיר כללי Inbound עם 0.0.0.0/0\nלהשתמש ב-VPN או Bastion Host לגישה מרחוק' },
        { category: 'CSPM', title: 'MFA לא מופעל למשתמשי Root/Admin', severity: 'critical', description: 'חשבונות Root או Admin ללא אימות דו-שלבי (MFA).', impact: 'סיכון גבוה לגניבת חשבון ניהולי, גישה מלאה לכל משאבי הענן.', recs: 'להפעיל MFA לכל חשבונות Root ו-Admin\nלהשתמש ב-Hardware MFA Token לחשבון Root\nלהגדיר מדיניות ארגונית המחייבת MFA' },
        { category: 'CSPM', title: 'הצפנה לא מופעלת על אחסון (EBS/Disk)', severity: 'medium', description: 'זוהו דיסקים (EBS Volumes / Managed Disks) ללא הצפנה.', impact: 'נתונים בדיסק חשופים במקרה של גישה פיזית או גניבת Snapshot.', recs: 'להפעיל הצפנת ברירת מחדל לכל הדיסקים החדשים\nלהצפין דיסקים קיימים באמצעות Snapshot + Copy with encryption\nלהשתמש ב-KMS Keys מנוהלים' },
        { category: 'CSPM', title: 'IAM Policy עם הרשאות Admin מלאות (*:*)', severity: 'high', description: 'זוהתה מדיניות IAM המעניקה הרשאות מלאות (AdministratorAccess או *:*).', impact: 'הרשאות יתר מאפשרות גישה בלתי מוגבלת לכל המשאבים, עקרון Least Privilege מופר.', recs: 'להחליף ב-IAM Policies ממוקדות לפי תפקיד\nליישם עקרון Least Privilege\nלבצע IAM Access Analyzer לזיהוי הרשאות לא בשימוש' },
        { category: 'CSPM', title: 'CloudTrail / Audit Logging לא מופעל', severity: 'high', description: 'שירות רישום פעולות (CloudTrail / Activity Log) לא מופעל או מוגדר חלקית.', impact: 'חוסר יכולת לזהות פעילות חשודה, קושי בחקירת אירועים ועמידה ברגולציה.', recs: 'להפעיל CloudTrail / Audit Logging בכל האזורים\nלהגדיר שמירה ב-S3 Bucket מוצפן עם Lifecycle Policy\nלהפעיל Log File Validation' },
        { category: 'KSPM', title: 'Pod רץ עם הרשאות Root', severity: 'high', description: 'זוהו Pods הרצים עם SecurityContext של root (runAsUser: 0).', impact: 'פריצה ל-Pod עם הרשאות root מאפשרת Container Escape ופגיעה ב-Node.', recs: 'להגדיר runAsNonRoot: true ב-SecurityContext\nלהשתמש ב-PodSecurityPolicy / PodSecurityStandards\nלהגביל capabilities עם drop: ALL' },
        { category: 'NEXP', title: 'Database חשוף לאינטרנט', severity: 'critical', description: 'שירות Database (RDS/SQL/CosmosDB) נגיש ישירות מהאינטרנט.', impact: 'חשיפה ישירה של בסיס הנתונים לתקיפות Brute Force, SQL Injection ודליפת מידע.', recs: 'להעביר את ה-Database ל-Private Subnet\nלבטל Public Accessibility\nלהגדיר גישה דרך VPN או Private Endpoint בלבד' },
        { category: 'VULN', title: 'ספריות עם פגיעויות ידועות (CVE)', severity: 'high', description: 'זוהו ספריות / חבילות תוכנה עם פגיעויות ידועות ברמת חומרה גבוהה.', impact: 'ניצול פגיעויות ידועות עלול לאפשר הרצת קוד מרחוק, דליפת מידע או השבתת שירות.', recs: 'לעדכן את הספריות לגרסאות מתוקנות\nלהפעיל סריקת פגיעויות אוטומטית ב-CI/CD\nלהגדיר מדיניות חסימה לפגיעויות Critical/High' },
        { category: 'DSPM', title: 'נתונים רגישים ללא סיווג או הגנה', severity: 'medium', description: 'זוהו מאגרי נתונים המכילים מידע רגיש (PII/PHI/PCI) ללא סיווג או בקרות הגנה מתאימות.', impact: 'חוסר סיווג מקשה על אכיפת מדיניות הגנת מידע ועמידה ברגולציה.', recs: 'לבצע סריקת Data Discovery וסיווג אוטומטי\nלהגדיר תגיות סיווג (Classification Tags)\nליישם בקרות גישה מבוססות סיווג' },
        // EAPM "smart" templates: the text is rebuilt from the data of the open finding (see template-fill.js)
        { category: 'EAPM', smart: 'gcp-sa', title: 'GCP excessive access for service account <SERVICE_ACCOUNT_EMAIL>', severity: 'high' },
        { category: 'EAPM', smart: 'gcp-user', title: 'GCP excessive access for user <USER_EMAIL>', severity: 'high' },
        { category: 'EAPM', smart: 'gcp-group', title: 'GCP excessive access for group <GROUP_NAME>', severity: 'high' },
        { category: 'EAPM', smart: 'aws-role', title: 'AWS excessive access for role <ROLE_NAME>', severity: 'high' },
        // VPC "smart" template: fixed impact + recs, description of the open finding is kept (see vpc-fill.js)
        { category: 'CSPM', smart: 'vpc-multi', title: 'VPC firewall rules should restrict MULTIPLE accesses', severity: 'high' },
        // SECR "smart" templates: same idea for exposed secrets (see secret-fill.js)
        { category: 'SECR', smart: 'secret-git', title: 'Git Credentials (<REPO_URL>)', severity: 'high' },
        { category: 'SECR', smart: 'secret-private-key', title: 'Private Key', severity: 'high' },
        { category: 'SECR', smart: 'secret-cloud-key', title: 'Cloud access key (AWS / GCP service account)', severity: 'high' },
        { category: 'SECR', smart: 'secret-gcp-refresh', title: 'GCP Refresh Token', severity: 'high' },
        { category: 'SECR', smart: 'secret-api-token', title: 'API token / PAT / secret key', severity: 'high' },
      ];
      // CSPM / HSPM / EOLM "smart" templates (see config-fill.js)
      configDropdownEntries().forEach(function(e) { findingTemplates.push(e); });

      // Populate template dropdown
      var templateSelect = document.getElementById('f-template');

      function populateTemplateDropdown() {
        // Clear existing options (except the first empty option)
        while (templateSelect.options.length > 1) {
          templateSelect.remove(1);
        }

        // Add all templates (hardcoded + custom)
        findingTemplates.forEach(function(t, idx) {
          var opt = document.createElement('option');
          opt.value = idx;
          // Show star prefix for custom templates
          var prefix = t.isCustom ? '★ ' : '';
          opt.textContent = prefix + '[' + t.category + '] ' + (t.isCustom ? t.name : t.title);
          templateSelect.appendChild(opt);
        });
      }

      // Initial population with hardcoded templates
      populateTemplateDropdown();

      // Fetch and merge custom templates
      fetch('/api/admin/templates?active=true')
        .then(function(res) {
          if (!res.ok) {
            // If request fails (e.g., user not admin), silently continue with hardcoded templates only
            return [];
          }
          return res.json();
        })
        .then(function(customTemplates) {
          if (customTemplates && customTemplates.length > 0) {
            // Convert API format to internal format and mark as custom
            customTemplates.forEach(function(ct) {
              findingTemplates.push({
                isCustom: true,
                name: ct.name,
                category: ct.category,
                severity: ct.severity,
                title: ct.title,
                description: ct.description || '',
                impact: ct.impact || '',
                recs: ct.recommendations || '',
              });
            });
            // Repopulate dropdown with merged templates
            populateTemplateDropdown();
          }
        })
        .catch(function(err) {
          // Silently fail - user may not have admin access or network issue
          console.warn('Failed to load custom templates:', err);
        });

      function t_filled() { return t('התבנית הופעלה — כל הנתונים הושלמו מהממצא'); }
      function t_missing(names) {
        return tFormat('התבנית הופעלה — לא נמצאו נתונים עבור: {names} (יש להשלים ידנית)', {
          names: names.map(function(n) { return '<' + n + '>'; }).join(', ')
        });
      }

      templateSelect.addEventListener('change', function() {
        if (this.value === '') return;
        var idx = parseInt(this.value);
        if (isNaN(idx) || idx < 0 || idx >= findingTemplates.length) return;
        var t = findingTemplates[idx];
        if (!t) return;

        var categoryEl = document.getElementById('f-category');
        var titleEl = document.getElementById('f-title');
        var severityEl = document.getElementById('f-severity');
        var descEl = document.getElementById('f-description');
        var impactEl = document.getElementById('f-impact');
        var recsEl = document.getElementById('f-recs');

        // Smart template: take the data out of the finding that is open in the form and write it
        // into the template text. The severity of an existing finding is kept (Wiz's own rating).
        if (t.smart) {
          var techEl = document.getElementById('f-technical');
          var smartSrc = {
            title: titleEl ? titleEl.value : '',
            description: descEl ? descEl.value : '',
            impact: impactEl ? impactEl.value : '',
            technical: techEl ? techEl.value : '',
            recs: recsEl ? recsEl.value : ''
          };
          var built = t.category === 'SECR'
            ? buildSecretFinding(t.smart, extractSecretData(smartSrc), smartSrc.title)
            : t.smart === VPC_MULTI
              ? buildVpcFinding(smartSrc.description)
              : CONFIG_VARIANTS.indexOf(t.smart) > -1
                ? buildConfigFinding(t.smart, extractConfigData(smartSrc), smartSrc.title)
                : buildEapmFinding(t.smart, extractEapmData(smartSrc));
          if (categoryEl) categoryEl.value = t.category || 'EAPM';
          prefillId();
          if (titleEl) titleEl.value = built.fields.title;
          if (descEl) descEl.value = built.fields.description;
          if (impactEl) impactEl.value = built.fields.impact;
          if (recsEl) recsEl.value = built.fields.recs;
          // Reference URLs live only in the technical details: add the ones the template found, keep every existing line
          if (techEl && built.fields.technicalAdd && built.fields.technicalAdd.length) {
            techEl.value = mergeTechnicalLines(techEl.value.split('\n').filter(function(l) { return l.trim(); }), built.fields.technicalAdd).join('\n');
          }
          if (severityEl && state.editingIndex === null) severityEl.value = t.severity || 'high';
          applyPriorityDefaultFromSeverity(); // BL-39: programmatic severity set fires no 'change'
          this.value = '';
          if (built.missing.length) {
            showToast(t_missing(built.missing), 'warning');
          } else {
            showToast(t_filled(), 'success');
          }
          if (titleEl) titleEl.focus();
          return;
        }

        if (categoryEl) categoryEl.value = t.category || 'CSPM';
        prefillId();
        if (titleEl) titleEl.value = t.title || '';
        if (severityEl) severityEl.value = t.severity || 'medium';
        applyPriorityDefaultFromSeverity(); // BL-39
        if (descEl) descEl.value = t.description || '';
        if (impactEl) impactEl.value = t.impact || '';
        if (recsEl) recsEl.value = t.recs || '';
        this.value = '';
        if (titleEl) titleEl.focus();
      });

      // --- Auto-generate finding ID per category ---
      export function generateNextId(prefix) {
        prefix = prefix || 'CSPM';
        var max = 0;
        state.findings.forEach(function(f) {
          var m = (f.id || '').match(new RegExp('^' + prefix + '-(\\d+)'));
          if (m) max = Math.max(max, parseInt(m[1], 10));
        });
        return prefix + '-' + String(max + 1).padStart(3, '0');
      }

      export function reorderFindingIds() {
        // Re-number IDs per category sequentially
        var counters = {};
        state.findings.forEach(function(f) {
          var m = (f.id || '').match(/^([A-Z]+)-\d+/);
          if (!m) return;
          var prefix = m[1];
          if (!counters[prefix]) counters[prefix] = 0;
          counters[prefix]++;
          f.id = prefix + '-' + String(counters[prefix]).padStart(3, '0');
        });
      }

      // Delete a finding (the detail "מחק" button and the "add filter rule" follow-up share this).
      // remember=false skips the product-memory 'deleted' entry — used when a filter rule already
      // keeps the finding out of future imports.
      export function removeFinding(finding, remember) {
        var idx = state.findings.indexOf(finding);
        if (idx < 0) return false;
        if (remember) saveToProductMemory(finding, 'deleted', (finding.exception && finding.exception.reason) || '');
        state.findings.splice(idx, 1);
        state.selectedFindingIndex = null;
        showFindingDetail(null);
        renderFindingsTable();
        showToast(t('ממצא נמחק'), 'info');
        promptReorderAfterDelete();
        return true;
      }

      export function promptReorderAfterDelete() {
        if (!state.findings.length) return;
        var byCategory = {};
        state.findings.forEach(function(f) {
          var m = (f.id || '').match(/^([A-Z]+)-(\d+)/);
          if (!m) return;
          if (!byCategory[m[1]]) byCategory[m[1]] = [];
          byCategory[m[1]].push(parseInt(m[2], 10));
        });
        var hasGap = false;
        Object.keys(byCategory).forEach(function(cat) {
          var nums = byCategory[cat].sort(function(a, b) { return a - b; });
          for (var i = 0; i < nums.length; i++) {
            if (nums[i] !== i + 1) { hasGap = true; break; }
          }
        });
        if (!hasGap) return;
        reorderFindingIds();
        renderFindingsTable();
        prefillId();
      }

      export function prefillId() {
        var idField = document.getElementById('f-id');
        if (!idField) return;
        if (state.editingIndex === null) {
          var catEl = document.getElementById('f-category');
          var cat = catEl ? catEl.value : 'CSPM';
          idField.value = generateNextId(cat);
          idField.readOnly = true;
        }
      }

      // Update ID when category changes
      document.getElementById('f-category').addEventListener('change', function() {
        if (state.editingIndex === null) {
          prefillId();
        } else {
          // Edit mode — auto-update the ID field to the next available slot
          // in the newly selected category.
          var newId = generateNextId(this.value);
          var idField = document.getElementById('f-id');
          if (idField) idField.value = newId;
        }
      });

      // Allow clicking the ID field to make it editable
      document.getElementById('f-id').addEventListener('click', function() {
        this.readOnly = false;
        this.select();
      });

      // --- Date field: DD/MM/YYYY text input (Israel format) ---
      const dateInput = document.getElementById('report-date');

      export function getTodayDDMMYYYY() {
        var d = new Date();
        var dd = String(d.getDate()).padStart(2, '0');
        var mm = String(d.getMonth() + 1).padStart(2, '0');
        var yyyy = d.getFullYear();
        return dd + '/' + mm + '/' + yyyy;
      }

      function getDateAsDDMMYYYY() {
        if (!dateInput) return '';
        return (dateInput.value || '').trim();
      }

      function setDateFromDDMMYYYY(str) {
        if (!dateInput) return;
        if (!str || typeof str !== 'string') { dateInput.value = ''; return; }
        // Accept DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY and normalize to DD/MM/YYYY
        var parts = str.split(/[.\-\/]/);
        if (parts.length !== 3) { dateInput.value = ''; return; }
        var d = parts[0], m = parts[1], y = parts[2];
        if (!d || !m || !y) { dateInput.value = ''; return; }
        dateInput.value = d.padStart(2, '0') + '/' + m.padStart(2, '0') + '/' + y;
      }

      // Today buttons
      document.getElementById('btn-date-today').addEventListener('click', function() {
        dateInput.value = getTodayDDMMYYYY();
      });

      // ── Range date picker sync (DD/MM/YYYY text inputs) ──
      var rangeFromInput = document.getElementById('report-range-from');
      var rangeToInput = document.getElementById('report-range-to');
      var rangeHidden = document.getElementById('report-range');

      function normalizeDateInput(input) {
        // Auto-format: if user types 8 digits, format as DD/MM/YYYY
        var raw = (input.value || '').replace(/[^\d\/]/g, '');
        var digits = raw.replace(/\D/g, '');
        if (digits.length === 8 && raw.indexOf('/') === -1) {
          input.value = digits.substring(0, 2) + '/' + digits.substring(2, 4) + '/' + digits.substring(4, 8);
        }
      }

      export function syncRangeFromPickers() {
        var from = (rangeFromInput.value || '').trim();
        var to = (rangeToInput.value || '').trim();
        if (from && to) {
          rangeHidden.value = from + ' - ' + to;
        } else if (from) {
          rangeHidden.value = from;
        } else if (to) {
          rangeHidden.value = to;
        } else {
          rangeHidden.value = '';
        }
      }

      export function syncPickersFromRange(rangeStr) {
        if (!rangeStr) {
          rangeFromInput.value = '';
          rangeToInput.value = '';
          return;
        }
        var dashIdx = rangeStr.indexOf(' - ');
        if (dashIdx >= 0) {
          rangeFromInput.value = rangeStr.substring(0, dashIdx).trim();
          rangeToInput.value = rangeStr.substring(dashIdx + 3).trim();
        } else {
          rangeFromInput.value = rangeStr.trim();
          rangeToInput.value = '';
        }
      }

      rangeFromInput.addEventListener('change', function() {
        normalizeDateInput(rangeFromInput);
        syncRangeFromPickers();
      });

      rangeToInput.addEventListener('change', function() {
        normalizeDateInput(rangeToInput);
        syncRangeFromPickers();
      });

      document.getElementById('btn-range-today').addEventListener('click', function() {
        var today = getTodayDDMMYYYY();
        if (!rangeFromInput.value) {
          rangeFromInput.value = today;
        }
        rangeToInput.value = today;
        syncRangeFromPickers();
      });

      // ── Calendar picker buttons (🗓) ──
      // Map: hidden date input → visible text input
      var pickerTargetMap = {
        'report-range-from-picker': 'report-range-from',
        'report-range-to-picker': 'report-range-to',
        'report-date-picker': 'report-date'
      };

      function isoToDDMMYYYY(iso) {
        if (!iso) return '';
        var p = iso.split('-');
        if (p.length !== 3) return '';
        return p[2] + '/' + p[1] + '/' + p[0];
      }

      function ddmmyyyyToISO(str) {
        if (!str) return '';
        var p = str.split(/[.\-\/]/);
        if (p.length !== 3) return '';
        return p[2] + '-' + p[1].padStart(2, '0') + '-' + p[0].padStart(2, '0');
      }

      // Wire all 🗓 buttons
      document.querySelectorAll('.date-picker-btn').forEach(function(btn) {
        var pickerId = btn.getAttribute('data-picker');
        var picker = document.getElementById(pickerId);
        if (!picker) return;

        btn.addEventListener('click', function() {
          // Pre-fill picker from current text value
          var targetId = pickerTargetMap[pickerId];
          var textInput = targetId ? document.getElementById(targetId) : null;
          if (textInput && textInput.value) {
            var iso = ddmmyyyyToISO(textInput.value);
            if (iso) picker.value = iso;
          }
          picker.showPicker();
        });

        picker.addEventListener('change', function() {
          var targetId = pickerTargetMap[pickerId];
          var textInput = targetId ? document.getElementById(targetId) : null;
          if (textInput && picker.value) {
            textInput.value = isoToDDMMYYYY(picker.value);
            // Trigger sync for range fields
            if (targetId === 'report-range-from' || targetId === 'report-range-to') {
              syncRangeFromPickers();
            }
          }
        });
      });

      // --- Priority custom field toggle ---
      const priorityCustomWrapper = document.getElementById('priority-custom-wrapper');

      function updatePriorityCustomVisibility() {
        if (prioritySelect.value === 'custom') {
          priorityCustomWrapper.classList.remove('collapsed');
          priorityCustomWrapper.classList.add('visible');
          priorityCustom.focus();
        } else {
          priorityCustomWrapper.classList.remove('visible');
          priorityCustomWrapper.classList.add('collapsed');
          priorityCustom.value = '';
        }
      }

      prioritySelect.addEventListener('change', function() {
        priorityTouched = true;
        updatePriorityCustomVisibility();
      });
      updatePriorityCustomVisibility();

      // --- Severity → priority auto-default ---
      // BL-39: the map lives in priority-defaults.js (shared by every creation path).
      // Fills the form's priority from the severity field only while it is empty and untouched.
      // Also called by the template dropdown, which sets #f-severity without firing 'change'.
      function applyPriorityDefaultFromSeverity() {
        if (!priorityTouched && prioritySelect.value === '') {
          const mapped = defaultPriorityForSeverity(document.getElementById('f-severity').value);
          if (mapped) prioritySelect.value = mapped;
        }
      }
      document.getElementById('f-severity').addEventListener('change', applyPriorityDefaultFromSeverity);

      // Exception checkbox toggle
      (function() {
        var excCheck = document.getElementById('f-exception');
        var excReasonWrap = document.getElementById('f-exception-reason-wrap');
        if (excCheck && excReasonWrap) {
          excCheck.addEventListener('change', function() {
            excReasonWrap.style.display = this.checked ? '' : 'none';
          });
        }
      })();

      // --- Ctrl+Enter shortcut ---
      document.addEventListener('keydown', function(e) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          const active = document.activeElement;
          const findingForm = document.getElementById('panel-finding-form');
          if (findingForm && findingForm.contains(active)) {
            e.preventDefault();
            handleAddOrUpdateFinding();
          }
        }
      });

      // --- Keyboard navigation for findings table (J/K/E/D) ---
      var kbSelectedIdx = -1;

      function highlightFindingRow(idx) {
        var rows = tableWrapper.querySelectorAll('tbody tr');
        rows.forEach(function(r, i) {
          r.style.outline = i === idx ? '2px solid var(--accent)' : '';
          r.style.outlineOffset = i === idx ? '-2px' : '';
        });
        if (rows[idx]) rows[idx].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }

      document.addEventListener('keydown', function(e) {
        // Only when not focused on an input/textarea/select
        var tag = (document.activeElement || {}).tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (!state.findings.length) return;

        if (e.key === 'j' || e.key === 'J') {
          e.preventDefault();
          kbSelectedIdx = Math.min(kbSelectedIdx + 1, state.findings.length - 1);
          highlightFindingRow(kbSelectedIdx);
        } else if (e.key === 'k' || e.key === 'K') {
          e.preventDefault();
          kbSelectedIdx = Math.max(kbSelectedIdx - 1, 0);
          highlightFindingRow(kbSelectedIdx);
        } else if ((e.key === 'e' || e.key === 'E') && kbSelectedIdx >= 0) {
          e.preventDefault();
          startEditFinding(kbSelectedIdx);
        } else if ((e.key === 'd' || e.key === 'D') && kbSelectedIdx >= 0) {
          e.preventDefault();
          styledConfirm(tFormat('למחוק ממצא {id}?', { id: state.findings[kbSelectedIdx].id || '' }), {
            icon: '🗑️', title: t('מחיקת ממצא'), confirmText: t('מחק'), cancelText: t('ביטול'), danger: true
          }).then(function(yes) {
            if (yes) {
              saveToProductMemory(state.findings[kbSelectedIdx], 'deleted', (state.findings[kbSelectedIdx].exception && state.findings[kbSelectedIdx].exception.reason) || '');
              state.findings.splice(kbSelectedIdx, 1);
              if (kbSelectedIdx >= state.findings.length) kbSelectedIdx = state.findings.length - 1;
              renderFindingsTable();
              highlightFindingRow(kbSelectedIdx);
              promptReorderAfterDelete();
            }
          });
        }
      });

      // בניית Snapshot של כל הדו"ח (meta + state.findings)
      export function buildSnapshot() {
        const snapshot = {
          version: 1,
          meta: {
            client:          document.getElementById('report-client').value,
            subscriptionIds: document.getElementById('report-subscription-ids').value,
            cloud:           document.getElementById('report-cloud')?.value || '',
            env:             [...document.querySelectorAll('input[name="report-env-stage"]:checked')].map(cb => cb.value).join(','),
            range:       document.getElementById('report-range').value,
            consultant:  document.getElementById('report-consultant').value,
            reportDate:  getDateAsDDMMYYYY(),
            reportRisk:  document.getElementById('report-risk').value,
            execSummary: document.getElementById('report-exec-summary').value,
            keyTopics:   document.getElementById('report-key-topics').value,
            teamName:    document.getElementById('report-team-name').value,
            orgName:     document.getElementById('report-org-name').value,
            footerText:  document.getElementById('report-footer-text').value,
            coverNote:   document.getElementById('report-cover-note').value,
            coverImage:  (coverImageDataUrl !== defaultCoverImageDataUrl) ? coverImageDataUrl : null,
            reportVersion: document.getElementById('report-version').value,
            reportLang: document.getElementById('report-lang').value
          },
          // Strip transient client-side fields before serializing
          findings: state.findings.map(function(f) {
            if (!f || typeof f !== 'object') return f;
            var copy = Object.assign({}, f);
            delete copy._wizSourceId;
            delete copy.notes;
            return copy;
          }),
          // Save in-progress form draft so refresh doesn't lose work
          formDraft: {
            editingIndex: state.editingIndex,
            id:          document.getElementById('f-id').value,
            title:       document.getElementById('f-title').value,
            severity:    document.getElementById('f-severity').value,
            category:    document.getElementById('f-category').value,
            description: document.getElementById('f-description').value,
            impact:      document.getElementById('f-impact').value,
            technical:   document.getElementById('f-technical').value,
            policies:    document.getElementById('f-policies').value,
            recs:        document.getElementById('f-recs').value,
            owner:       document.getElementById('f-owner').value,
            prioritySelect: prioritySelect.value,
            priorityCustom: priorityCustom.value,
            evidence:    pendingEvidenceList.slice()
          }
        };
        return snapshot;
      }

      // Create a lightweight hash of the snapshot for dirty-state comparison
      function _snapshotHash(snapshot) {
        // Simple hash: findings count + JSON.stringify length
        // Not cryptographically secure, but sufficient for dirty-state detection
        const findingsStr = JSON.stringify(snapshot.findings || []);
        return `${(snapshot.findings || []).length}-${findingsStr.length}`;
      }

      // Check if there are unsaved changes
      export function hasUnsavedChanges() {
        if (state.lastSavedSnapshotHash === null) {
          // No baseline — assume clean (fresh session or just loaded)
          return false;
        }
        const currentSnapshot = buildSnapshot();
        const currentHash = _snapshotHash(currentSnapshot);
        return currentHash !== state.lastSavedSnapshotHash;
      }

      // טעינת Snapshot לדו"ח
      export function applySnapshot(snapshot) {
        if (!snapshot || typeof snapshot !== 'object') {
          alert(t('קובץ JSON לא תקין.'));
          return;
        }
        if (!snapshot.meta || !Array.isArray(snapshot.findings)) {
          alert(t('קובץ JSON לא תואם לפורמט המחולל.'));
          return;
        }

        const m = snapshot.meta;

        document.getElementById('report-client').value           = m.client          || '';
        document.getElementById('report-subscription-ids').value = m.subscriptionIds || '';
        // data migration: old snapshots have env = cloud provider name
        let _cloud = m.cloud || '';
        let _env   = m.env   || '';
        if (!_cloud && _env && /^(aws|gcp|azure|multi-cloud)$/i.test(_env.trim())) {
          _cloud = _env;
          _env   = '';
        }
        const _cloudEl = document.getElementById('report-cloud');
        if (_cloudEl) _cloudEl.value = _cloud;
        const _envValues = _env ? _env.split(',').map(s => s.trim()) : [];
        document.querySelectorAll('input[name="report-env-stage"]').forEach(cb => {
          cb.checked = _envValues.includes(cb.value);
        });
        document.getElementById('report-range').value       = m.range       || '';
        syncPickersFromRange(m.range || '');
        document.getElementById('report-consultant').value  = m.consultant  || '';
        setDateFromDDMMYYYY(m.reportDate || '');
        document.getElementById('report-risk').value        = m.reportRisk  || '';
        document.getElementById('report-exec-summary').value= m.execSummary || '';
        document.getElementById('report-key-topics').value  = m.keyTopics   || '';
        document.getElementById('report-team-name').value   = m.teamName    || '';
        document.getElementById('report-org-name').value    = m.orgName     || '';
        document.getElementById('report-footer-text').value = m.footerText  || '';
        document.getElementById('report-cover-note').value  = m.coverNote   || '';
        document.getElementById('report-version').value    = m.reportVersion || '1.0';
        document.getElementById('report-lang').value       = m.reportLang || 'he';

        const sysVerBadge = document.getElementById('system-version-badge');
        if (sysVerBadge) {
          const ver = snapshot.version;
          sysVerBadge.textContent = (typeof ver === 'string' && ver) ? 'v' + ver : '—';
        }

        // Restore custom cover image if present
        if (m.coverImage) {
          showCoverPreview(m.coverImage);
        } else {
          coverImageDataUrl = defaultCoverImageDataUrl;
          coverImagePreview.innerHTML = '';
          coverImageInput.value = '';
        }

        // ניקוי רשימת הממצאים והזנתם מחדש
        state.findings.length = 0;

        snapshot.findings.forEach(f => {
          var loaded = {
            id:          f.id          || '',
            title:       f.title       || '',
            severity:    f.severity    || 'medium',
            category:    f.category    || 'CSPM',
            description: f.description || '',
            impact:      f.impact      || '',
            technical: Array.isArray(f.technical)
              ? f.technical
              : splitLines(f.technical || ''),
            policies: Array.isArray(f.policies)
              ? f.policies
              : splitLines(f.policies || ''),
            recs: Array.isArray(f.recs)
              ? f.recs
              : splitLines(f.recs || ''),
            priority: f.priority || '',
            owner: f.owner || '',
            evidence: Array.isArray(f.evidence) ? f.evidence : (f.evidence ? [f.evidence] : []),
            exception: (f.exception && typeof f.exception === 'object')
              ? { active: !!f.exception.active, reason: f.exception.reason || '' }
              : { active: false, reason: '' },
            notes: Array.isArray(f.notes) ? f.notes : []
          };
          // BL-12: carry temp-action markers through (absent in older snapshots -> left unset)
          if (f.exception && typeof f.exception === 'object' && typeof f.exception.source === 'string' && f.exception.source) {
            loaded.exception.source = f.exception.source;
          }
          // BL-23: preserve the dismissal kind ('acknowledge'); absent = legacy exclude
          if (f.exception && typeof f.exception === 'object' && f.exception.active && f.exception.kind === 'acknowledge') {
            loaded.exception.kind = 'acknowledge';
          }
          if (f._wasTempActioned) {
            loaded._wasTempActioned = true;
            if (typeof f._tempActionReason === 'string') loaded._tempActionReason = f._tempActionReason;
          }
          if (typeof f._sourceSubscription === 'string' && f._sourceSubscription) {
            loaded._sourceSubscription = f._sourceSubscription;
          }
          if (f._pipelineScan === true) loaded._pipelineScan = true; // BL-31
          // BL-31: merged pipeline finding -> every contributing subscription (one memory entry each)
          if (Array.isArray(f._sourceSubscriptions) && f._sourceSubscriptions.length) {
            loaded._sourceSubscriptions = f._sourceSubscriptions.filter(function(x) { return typeof x === 'string' && x; });
          }
          // BL-24: stable rule key (memory matching) and the UI-only "matched loosely" marker
          if (typeof f._ruleKey === 'string' && f._ruleKey) loaded._ruleKey = f._ruleKey;
          if (f._matchedLoosely) loaded._matchedLoosely = true;
          // Full resource list behind the capped "ועוד N..." technical line
          if (Array.isArray(f._resources) && f._resources.length) loaded._resources = f._resources.filter(function(r) { return typeof r === 'string'; });
          state.findings.push(loaded);
        });

        resetEditState();
        renderFindingsTable();

        // Restore in-progress form draft if present
        if (snapshot.formDraft) {
          const d = snapshot.formDraft;
          const hasContent = d.title || d.description || d.impact || d.technical || d.policies || d.recs;
          if (hasContent || d.editingIndex !== null) {
            document.getElementById('f-id').value = d.id || '';
            document.getElementById('f-title').value = d.title || '';
            document.getElementById('f-severity').value = d.severity || 'medium';
            document.getElementById('f-category').value = d.category || 'CSPM';
            document.getElementById('f-description').value = d.description || '';
            document.getElementById('f-impact').value = d.impact || '';
            document.getElementById('f-technical').value = d.technical || '';
            document.getElementById('f-policies').value = d.policies || '';
            document.getElementById('f-recs').value = d.recs || '';
            document.getElementById('f-owner').value = d.owner || '';
            prioritySelect.value = d.prioritySelect || '';
            priorityCustom.value = d.priorityCustom || '';
            updatePriorityCustomVisibility();

            if (Array.isArray(d.evidence) && d.evidence.length) {
              pendingEvidenceList = d.evidence.slice();
              renderEvidencePreviews();
            }

            if (d.editingIndex !== null && d.editingIndex >= 0 && d.editingIndex < state.findings.length) {
              state.editingIndex = d.editingIndex;
              addBtn.textContent = t('עדכן ממצא');
              cancelEditBtn.style.display = 'inline-block';
              editState.textContent = tFormat('מצב: עריכת ממצא #{n}', { n: state.editingIndex + 1 });
            }
          }
        }

        // Track whether the loaded version is a draft so preview/export callers can
        // show the watermark when appropriate.  snapshot.status is set by products.js
        // when loading from the timeline; it is undefined for local-file imports, so we
        // fall back to null (no watermark).
        state.loadedVersionStatus = snapshot.status || null;

        statusMsg.textContent =
          t('נטען דו"ח קיים') +
          (m.reportDate ? tFormat(' (תאריך דו"ח: {date}).', { date: m.reportDate }) : '.');

        // Update saved snapshot hash baseline (BL-30: dirty-state tracking)
        state.lastSavedSnapshotHash = _snapshotHash(snapshot);

        // Update duplicates button state (BL-07)
        updateDuplicatesButtonState();
      }

      export function renderFindingsTable() {
              // Update state.findings count badge on tab
              var findingsTab = document.getElementById('tab-findings-list');
              if (findingsTab) {
                var tabIcon = '<span class="sidebar-item-icon">◆</span> ';
                findingsTab.innerHTML = tabIcon + escapeHtml(t('ממצאים')) + ' <span class="sidebar-badge" id="step-findings-count">' + (state.findings.length || '') + '</span>';
              }
              var listCountEl = document.getElementById('findings-list-count');
              if (listCountEl) listCountEl.textContent = countPhrase(state.findings.length, 'ממצא אחד', '{n} ממצאים');
              updateStepper();

              var batchActions = document.getElementById('batch-actions');

              if (!state.findings.length) {
                tableWrapper.innerHTML = '<div class="empty-state">' +
                  '<div class="empty-state-icon">📋</div>' +
                  '<div class="empty-state-text">' + escapeHtml(t('אין עדיין ממצאים בדו"ח')) + '</div>' +
                  '<div class="empty-state-actions">' +
                    '<button class="btn btn-primary btn-sm" onclick="document.getElementById(\'tab-finding-form\').click()">' + escapeHtml(t('➕ הוסף ממצא ידנית')) + '</button>' +
                    '<button class="btn btn-secondary btn-sm" onclick="document.getElementById(\'tab-wizi\').click()">' + escapeHtml(t('🔍 ייבא מ-Wizi')) + '</button>' +
                    '<button class="btn btn-secondary btn-sm" onclick="document.getElementById(\'btn-import-csv\').click()">' + escapeHtml(t('📄 ייבא CSV')) + '</button>' +
                  '</div>' +
                '</div>';
                genBtn.disabled = true;
                dlBtn.disabled  = true;
                var _pdfBtn = document.getElementById('btn-render-pdf');
                if (_pdfBtn) _pdfBtn.disabled = true;
                if (batchActions) batchActions.style.display = 'none';
                renderCategoryBadges();
                return;
              }

              // Apply filters
              var searchText = (document.getElementById('findings-search').value || '').toLowerCase();
              var filterCat = document.getElementById('findings-filter-category').value;
              var filterSev = document.getElementById('findings-filter-severity').value;
              var filterExcOnly = !!(document.getElementById('findings-filter-show-exceptions') || {}).checked;
              // BL-23: kind filters; when either is ticked a finding must match at least one ticked kind
              // (acknowledged = hidden from report; excluded = any other active exception)
              var filterAck = !!(document.getElementById('findings-filter-show-acknowledged') || {}).checked;
              var filterExcl = !!(document.getElementById('findings-filter-show-excluded') || {}).checked;

              var filtered = [];
              state.findings.forEach(function(f, idx) {
                if (searchText && (f.title || '').toLowerCase().indexOf(searchText) < 0 && (f.id || '').toLowerCase().indexOf(searchText) < 0) return;
                if (filterCat && f.category !== filterCat) return;
                if (filterSev && f.severity !== filterSev) return;
                if (filterExcOnly && !(f.exception && f.exception.active)) return;
                if (filterAck || filterExcl) {
                  var _act = !!(f.exception && f.exception.active);
                  var _ak = isAcknowledgedFinding(f);
                  if (!((filterAck && _ak) || (filterExcl && _act && !_ak))) return;
                }
                filtered.push({ f: f, idx: idx });
              });

              // Apply sort
              if (state.findingsSortState.col) {
                var sevOrder = { critical: 1, high: 2, medium: 3, low: 4, info: 5 };
                filtered.sort(function(a, b) {
                  var va, vb;
                  var col = state.findingsSortState.col;
                  if (col === 'id') { va = a.f.id || ''; vb = b.f.id || ''; }
                  else if (col === 'category') { va = a.f.category || ''; vb = b.f.category || ''; }
                  else if (col === 'title') { va = (a.f.title || '').toLowerCase(); vb = (b.f.title || '').toLowerCase(); }
                  else if (col === 'severity') { va = sevOrder[a.f.severity] || 9; vb = sevOrder[b.f.severity] || 9; }
                  else if (col === 'owner') { va = (a.f.owner || '').toLowerCase(); vb = (b.f.owner || '').toLowerCase(); }
                  else { va = ''; vb = ''; }
                  if (va < vb) return state.findingsSortState.dir === 'asc' ? -1 : 1;
                  if (va > vb) return state.findingsSortState.dir === 'asc' ? 1 : -1;
                  return 0;
                });
              }

              var filterNote = filtered.length < state.findings.length ? ' ' + tFormat('(מציג {a} מתוך {b})', { a: filtered.length, b: state.findings.length }) : '';

              // Pagination
              var totalFiltered = filtered.length;
              var fTotalPages = Math.ceil(totalFiltered / state.findingsPageState.pageSize);
              if (state.findingsPageState.page >= fTotalPages && fTotalPages > 0) state.findingsPageState.page = fTotalPages - 1;
              var fStart = state.findingsPageState.page * state.findingsPageState.pageSize;
              var fEnd = Math.min(fStart + state.findingsPageState.pageSize, totalFiltered);
              var pagedFiltered = filtered.slice(fStart, fEnd);

              function fSortInd(col) {
                if (state.findingsSortState.col !== col) return ' <span class="sort-arrow">⇅</span>';
                return state.findingsSortState.dir === 'asc' ? ' <span class="sort-arrow active">↑</span>' : ' <span class="sort-arrow active">↓</span>';
              }

              let html = '';
              html += '<table><caption class="muted small-text">' + tFormat('{a}–{b} מתוך {c}', { a: fStart + 1, b: fEnd, c: totalFiltered }) + filterNote + '</caption><thead><tr>' +
                '<th><input type="checkbox" id="finding-check-all" class="finding-check"></th>' +
                '<th>#</th>' +
                '<th class="sortable-th" data-findings-sort="id">' + escapeHtml(t('מזהה')) + '' + fSortInd('id') + '</th>' +
                '<th class="sortable-th" data-findings-sort="title">' + escapeHtml(t('כותרת')) + '' + fSortInd('title') + '</th>' +
                '<th class="sortable-th" data-findings-sort="severity">' + escapeHtml(t('חומרה')) + '' + fSortInd('severity') + '</th>' +
                '</tr></thead><tbody>';

              pagedFiltered.forEach(function(item) {
                var f = item.f;
                var idx = item.idx;
                const sev = state.severityMap[f.severity] || state.severityMap.medium;
                var isExc = !!(f.exception && f.exception.active);
                // BL-12: Check for temp-exception vs regular exception
                var isTempExcepted = !!(f.exception && f.exception.source === 'temp_excepted');
                var isAck = isAcknowledgedFinding(f);
                var excBadge = isTempExcepted
                  ? ' <span class="badge-temp-exception">' + escapeHtml(t('⏱ מוחרג זמנית')) + '</span>'
                  : (isAck ? ' <span class="badge-acknowledged">' + escapeHtml(t('מאושר — לא יודפס')) + '</span>'
                    : (isExc ? ' <span class="badge-exception">' + escapeHtml(t('מוחרג')) + '</span>' : ''));
                if (f._matchedLoosely) {
                  excBadge += ' <span class="badge-loose-match" title="' + escapeHtml(t('הותאם באופן חלקי — נא לבדוק')) + '">' + escapeHtml(t('בדיקת התאמה')) + '</span>';
                }
                var rowStyle = (isExc && !isAck) ? ' style="opacity:0.65;"' : '';
                var rowClass = isAck ? ' class="is-acknowledged"' : '';

                html += '<tr data-idx="' + idx + '"' + rowClass + rowStyle + '>' +
                  '<td><input type="checkbox" class="finding-check finding-row-check" data-idx="' + idx + '"></td>' +
                  '<td>' + (idx + 1) + '</td>' +
                  '<td class="finding-id-cell" style="font-family:monospace;font-size:10px;">' + escapeHtml(f.id || '') + '</td>' +
                  '<td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(f.title || '') + excBadge + '</td>' +
                  '<td><span class="severity-chip ' + sev.class + '">' + escapeHtml(t(sev.text)) + '</span></td>' +
                  '</tr>';
              });

              html += '</tbody></table>';

              // Pagination nav below table
              if (fTotalPages > 1) {
                html += '<div class="bulk-pagination-bottom">';
                html += '<button class="btn btn-secondary btn-sm bulk-page-btn" id="findings-page-prev"' + (state.findingsPageState.page === 0 ? ' disabled' : '') + '>▶</button>';
                html += '<span class="bulk-pagination-page">' + (state.findingsPageState.page + 1) + ' / ' + fTotalPages + '</span>';
                html += '<button class="btn btn-secondary btn-sm bulk-page-btn" id="findings-page-next"' + (state.findingsPageState.page >= fTotalPages - 1 ? ' disabled' : '') + '>◀</button>';
                html += '</div>';
              }

              tableWrapper.innerHTML = html;
              genBtn.disabled = false;
              dlBtn.disabled  = false;
              var _pdfBtn = document.getElementById('btn-render-pdf');
              if (_pdfBtn) _pdfBtn.disabled = false;

              // Wire action buttons
              tableWrapper.querySelectorAll('button[data-action]').forEach(btn => {
                btn.addEventListener('click', function() {
                  const action = this.getAttribute('data-action');
                  const idx = parseInt(this.getAttribute('data-idx'), 10);
                  if (Number.isNaN(idx)) return;

                  if (action === 'delete') {
                    saveToProductMemory(state.findings[idx], 'deleted', (state.findings[idx].exception && state.findings[idx].exception.reason) || '');
                    state.findings.splice(idx, 1);
                    if (state.editingIndex === idx) resetEditState();
                    else if (state.editingIndex !== null && idx < state.editingIndex) state.editingIndex--;
                    renderFindingsTable();
                    showToast(t('ממצא נמחק'), 'info');
                    promptReorderAfterDelete();
                  } else if (action === 'preview') {
                    showFindingDetail(idx);
                  } else if (action === 'edit') {
                    startEditFinding(idx);
                  } else if (action === 'dup') {
                    const orig = state.findings[idx];
                    const dup = JSON.parse(JSON.stringify(orig));
                    dup.id = generateNextId(dup.category || 'CSPM');
                    state.findings.splice(idx + 1, 0, dup);
                    renderFindingsTable();
                    showToast(t('שוכפל {a} → {b}').replace('{a}', orig.id).replace('{b}', dup.id), 'success');
                  }
                });
              });

              // Wire row click to show detail
              tableWrapper.querySelectorAll('tr[data-idx]').forEach(function(row) {
                row.addEventListener('click', function(e) {
                  if (e.target.closest('button') || e.target.closest('input') || e.target.closest('.inline-editable')) return;
                  var idx = parseInt(row.getAttribute('data-idx'));
                  if (!isNaN(idx)) showFindingDetail(idx);
                });
              });

              // Wire inline edit (click severity chip to cycle, click title to edit)
              tableWrapper.querySelectorAll('.inline-editable').forEach(function(cell) {
                cell.addEventListener('click', function(e) {
                  var idx = parseInt(cell.getAttribute('data-idx'), 10);
                  var field = cell.getAttribute('data-field');
                  if (Number.isNaN(idx) || !state.findings[idx]) return;

                  if (field === 'severity') {
                    e.stopPropagation();
                    var sevOrder = ['critical', 'high', 'medium', 'low', 'info'];
                    var cur = sevOrder.indexOf(state.findings[idx].severity);
                    state.findings[idx].severity = sevOrder[(cur + 1) % sevOrder.length];
                    renderFindingsTable();
                    autoSave();
                  } else if (field === 'title' || field === 'owner') {
                    var current = field === 'title' ? (state.findings[idx].title || '') : (state.findings[idx].owner || '');
                    var input = document.createElement('input');
                    input.type = 'text';
                    input.value = current;
                    input.className = 'filter-input';
                    input.style.fontSize = '12px';
                    input.style.padding = '4px 8px';
                    input.style.width = '100%';
                    if (field === 'owner') input.placeholder = t('צוות / בעלים...');
                    cell.textContent = '';
                    cell.appendChild(input);
                    input.focus();
                    input.select();
                    function finishEdit() {
                      var val = input.value.trim();
                      if (field === 'title') {
                        if (val) state.findings[idx].title = val;
                      } else {
                        state.findings[idx].owner = val;
                      }
                      renderFindingsTable();
                      autoSave();
                    }
                    input.addEventListener('blur', finishEdit);
                    input.addEventListener('keydown', function(ke) {
                      if (ke.key === 'Enter') { ke.preventDefault(); finishEdit(); }
                      if (ke.key === 'Escape') { renderFindingsTable(); }
                    });
                  }
                });
              });

              // Wire checkboxes for batch actions
              var checkAll = document.getElementById('finding-check-all');
              if (checkAll) {
                checkAll.addEventListener('change', function() {
                  var checked = this.checked;
                  tableWrapper.querySelectorAll('.finding-row-check').forEach(function(cb) { cb.checked = checked; });
                  updateBatchActions();
                });
              }
              tableWrapper.querySelectorAll('.finding-row-check').forEach(function(cb) {
                cb.addEventListener('change', updateBatchActions);
              });

              // Category badges and drag-and-drop
              renderCategoryBadges();
              setupDragAndDrop();

              // Wire sortable headers for state.findings table
              tableWrapper.querySelectorAll('.sortable-th[data-findings-sort]').forEach(function(th) {
                th.addEventListener('click', function() {
                  var col = th.getAttribute('data-findings-sort');
                  if (state.findingsSortState.col === col) {
                    state.findingsSortState.dir = state.findingsSortState.dir === 'asc' ? 'desc' : 'asc';
                  } else {
                    state.findingsSortState.col = col;
                    state.findingsSortState.dir = 'asc';
                  }
                  state.findingsPageState.page = 0;
                  renderFindingsTable();
                });
              });

              // Wire pagination
              var fpPrev = document.getElementById('findings-page-prev');
              var fpNext = document.getElementById('findings-page-next');
              if (fpPrev) fpPrev.addEventListener('click', function() { state.findingsPageState.page--; renderFindingsTable(); });
              if (fpNext) fpNext.addEventListener('click', function() { state.findingsPageState.page++; renderFindingsTable(); });

              // Update duplicates button state (BL-07)
              updateDuplicatesButtonState();
            }

      // ── Batch actions ──
      export function getSelectedFindingIndices() {
        var indices = [];
        tableWrapper.querySelectorAll('.finding-row-check:checked').forEach(function(cb) {
          indices.push(parseInt(cb.getAttribute('data-idx'), 10));
        });
        return indices;
      }

      export function updateBatchActions() {
        var selected = getSelectedFindingIndices();
        var batchActions = document.getElementById('batch-actions');
        var batchCount = document.getElementById('batch-count');
        var batchCountInline = document.getElementById('batch-count-inline');
        if (selected.length > 0) {
          batchActions.style.display = '';
          batchCount.textContent = countPhrase(selected.length, 'ממצא אחד נבחר', '{n} ממצאים נבחרו');
          if (batchCountInline) {
            batchCountInline.textContent = countPhrase(selected.length, 'נבחר אחד', '{n} נבחרו');
            batchCountInline.style.display = 'inline-block';
          }
        } else {
          batchActions.style.display = 'none';
          if (batchCountInline) {
            batchCountInline.textContent = '';
            batchCountInline.style.display = 'none';
          }
          // Reset all batch controls so stale values don't appear on next selection
          document.getElementById('batch-severity').value = '';
          var _bp = document.getElementById('batch-priority'); if (_bp) _bp.value = '';
          var _bc = document.getElementById('batch-category'); if (_bc) _bc.value = '';
          var _bo = document.getElementById('batch-owner');    if (_bo) _bo.value = '';
        }
      }

      // Batch severity change
      document.getElementById('batch-severity').addEventListener('change', function() {
        var newSev = this.value;
        if (!newSev) return;
        var indices = getSelectedFindingIndices();
        indices.forEach(function(idx) {
          var f = state.findings[idx];
          if (!f) return;
          var oldSev = f.severity;
          f.severity = newSev;
          // BL-39: priority follows only if empty or still the OLD severity's default
          followSeverityChange(f, oldSev);
        });
        this.value = '';
        renderFindingsTable();
        autoSave();
        showToast(countPhrase(indices.length, 'חומרה עודכנה ל-1 ממצאים', 'חומרה עודכנה ל-{n} ממצאים'), 'success');
      });

      // Batch priority change
      var batchPriorityEl = document.getElementById('batch-priority');
      if (batchPriorityEl) {
        batchPriorityEl.addEventListener('change', function() {
          var newPri = this.value;
          if (!newPri) return;
          var indices = getSelectedFindingIndices();
          indices.forEach(function(idx) { if (state.findings[idx]) state.findings[idx].priority = newPri; });
          this.value = '';
          renderFindingsTable();
          autoSave();
          showToast(countPhrase(indices.length, 'עדיפות עודכנה ל-1 ממצאים', 'עדיפות עודכנה ל-{n} ממצאים'), 'success');
        });
      }

      // Batch owner change
      (function() {
        var batchOwnerInput = document.getElementById('batch-owner');
        if (!batchOwnerInput) return;
        batchOwnerInput.addEventListener('keydown', function(e) {
          if (e.key === 'Enter') {
            var newOwner = this.value.trim();
            if (!newOwner) return;
            var indices = getSelectedFindingIndices();
            if (!indices.length) return;
            indices.forEach(function(idx) { if (state.findings[idx]) state.findings[idx].owner = newOwner; });
            this.value = '';
            renderFindingsTable();
            autoSave();
            showToast(countPhrase(indices.length, 'בעלים עודכן ל-1 ממצאים', 'בעלים עודכן ל-{n} ממצאים'), 'success');
          }
        });
      })();

      // Batch category change
      var batchCategoryEl = document.getElementById('batch-category');
      if (batchCategoryEl) {
        batchCategoryEl.addEventListener('change', function() {
          var newCat = this.value;
          if (!newCat) return;
          var indices = getSelectedFindingIndices();
          indices.forEach(function(idx) {
            if (state.findings[idx]) {
              state.findings[idx].category = newCat;
              // Rewrite ID prefix so reorderFindingIds() groups by new category
              var m = (state.findings[idx].id || '').match(/^[A-Z]+(-\d+)$/);
              if (m) state.findings[idx].id = newCat + m[1];
            }
          });
          reorderFindingIds();
          this.value = '';
          renderFindingsTable();
          autoSave();
          showToast(countPhrase(indices.length, 'קטגוריה עודכנה ל-1 ממצאים', 'קטגוריה עודכנה ל-{n} ממצאים'), 'success');
        });
      }

      // Batch delete
      document.getElementById('btn-batch-delete').addEventListener('click', function() {
        var indices = getSelectedFindingIndices().sort(function(a, b) { return b - a; });
        if (!indices.length) return;
        confirmBatchDelete(indices.length).then(function(yes) {
          if (!yes) return;
          indices.forEach(function(idx) {
            saveToProductMemory(state.findings[idx], 'deleted', (state.findings[idx].exception && state.findings[idx].exception.reason) || '');
            state.findings.splice(idx, 1);
          });
          state.editingIndex = null;
          renderFindingsTable();
          autoSave();
          showToast(countPhrase(indices.length, '1 ממצאים נמחקו', '{n} ממצאים נמחקו'), 'info');
          promptReorderAfterDelete();
        });
      });

      // Batch AI enrich selected state.findings
      document.getElementById('btn-batch-ai-enrich').addEventListener('click', function() {
        var indices = getSelectedFindingIndices();
        if (!indices.length) {
          showToast(t('לא נבחרו ממצאים'), 'warning');
          return;
        }
        var selected = indices.map(function(idx) { return state.findings[idx]; }).filter(function(f) {
          if (!f.recs || !f.recs.length) return false;
          if (f.recs[0] && f.recs[0].indexOf('🤖') === 0) return false;
          if (f.recs.length === 1 && f.recs[0].indexOf('לטפל בממצא') === 0) return false;
          return true;
        });
        if (!selected.length) {
          showToast(t('כל הממצאים הנבחרים כבר כוללים סיכום AI'), 'info');
          return;
        }
        enrichFindingsWithAiSummaries(selected);
      });

      // Findings filter listeners
      document.getElementById('findings-search').addEventListener('input', renderFindingsTable);
      document.getElementById('findings-filter-category').addEventListener('change', renderFindingsTable);
      document.getElementById('findings-filter-severity').addEventListener('change', renderFindingsTable);
      var excFilterEl = document.getElementById('findings-filter-show-exceptions');
      if (excFilterEl) excFilterEl.addEventListener('change', renderFindingsTable);
      document.querySelectorAll('[data-filter-kind]').forEach(function(el) {
        el.addEventListener('change', renderFindingsTable);
      });

      // ── Category count badges ──
      export function renderCategoryBadges() {
        var badgesEl = document.getElementById('category-badges');
        if (!badgesEl) return;
        if (!state.findings.length) { badgesEl.innerHTML = ''; return; }
        var counts = {};
        state.findings.forEach(function(f) {
          var cat = f.category || 'CSPM';
          counts[cat] = (counts[cat] || 0) + 1;
        });
        var filterCat = document.getElementById('findings-filter-category');
        var html = '<span class="cat-badge' + (!filterCat.value ? ' active' : '') + '" data-cat="">' + escapeHtml(t('הכל')) + ' <span class="cat-count">' + state.findings.length + '</span></span>';
        Object.keys(counts).sort().forEach(function(cat) {
          var isActive = filterCat.value === cat;
          html += '<span class="cat-badge' + (isActive ? ' active' : '') + '" data-cat="' + cat + '">' + cat + ' <span class="cat-count">' + counts[cat] + '</span></span>';
        });
        badgesEl.innerHTML = html;
        badgesEl.querySelectorAll('.cat-badge').forEach(function(badge) {
          badge.addEventListener('click', function() {
            filterCat.value = badge.getAttribute('data-cat');
            renderFindingsTable();
          });
        });
      }

      // ── Finding preview panel ──
      var previewPanel = document.getElementById('finding-preview-panel');
      var previewPanelBody = document.getElementById('preview-panel-body');
      var previewPanelTitle = document.getElementById('preview-panel-title');
      var previewPanelEditBtn = document.getElementById('preview-panel-edit');
      var previewFindingIdx = null;

      document.getElementById('preview-panel-close').addEventListener('click', function() {
        previewPanel.style.display = 'none';
      });

      previewPanelEditBtn.addEventListener('click', function() {
        previewPanel.style.display = 'none';
        if (previewFindingIdx !== null) startEditFinding(previewFindingIdx);
      });


      // Close preview on Escape
      document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && previewPanel.style.display !== 'none') {
          previewPanel.style.display = 'none';
        }
      });

      // ── Drag and drop reorder ──
      var dragSrcIdx = null;

      export function setupDragAndDrop() {
        var rows = tableWrapper.querySelectorAll('tbody tr[data-idx]');
        rows.forEach(function(row) {
          var handle = row.querySelector('.drag-handle');
          if (!handle) return;

          handle.addEventListener('mousedown', function() {
            row.setAttribute('draggable', 'true');
          });

          row.addEventListener('dragstart', function(e) {
            dragSrcIdx = parseInt(row.getAttribute('data-idx'), 10);
            row.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', dragSrcIdx);
          });

          row.addEventListener('dragend', function() {
            row.classList.remove('dragging');
            row.removeAttribute('draggable');
            rows.forEach(function(r) { r.classList.remove('drag-over-top', 'drag-over-bottom'); });
          });

          row.addEventListener('dragover', function(e) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            var rect = row.getBoundingClientRect();
            var midY = rect.top + rect.height / 2;
            rows.forEach(function(r) { r.classList.remove('drag-over-top', 'drag-over-bottom'); });
            if (e.clientY < midY) {
              row.classList.add('drag-over-top');
            } else {
              row.classList.add('drag-over-bottom');
            }
          });

          row.addEventListener('dragleave', function() {
            row.classList.remove('drag-over-top', 'drag-over-bottom');
          });

          row.addEventListener('drop', function(e) {
            e.preventDefault();
            var targetIdx = parseInt(row.getAttribute('data-idx'), 10);
            if (dragSrcIdx === null || dragSrcIdx === targetIdx) return;

            var rect = row.getBoundingClientRect();
            var midY = rect.top + rect.height / 2;
            var insertBefore = e.clientY < midY;

            var item = state.findings.splice(dragSrcIdx, 1)[0];
            var newIdx = targetIdx;
            if (dragSrcIdx < targetIdx) newIdx--;
            if (!insertBefore) newIdx++;
            state.findings.splice(newIdx, 0, item);

            dragSrcIdx = null;
            renderFindingsTable();
            autoSave();
            showToast(t('ממצא הוזז'), 'info');
          });
        });
      }


      export function resetEditState() {
        state.editingIndex = null;
        addBtn.textContent = t('הוסף ממצא לרשימה');
        cancelEditBtn.style.display = 'none';
        editState.textContent = '';
        clearFindingForm();
      }

      export function clearFindingForm() {
        document.getElementById('f-id').value = '';
        document.getElementById('f-title').value = '';
        document.getElementById('f-severity').value = 'medium';
        document.getElementById('f-category').value = 'CSPM';
        document.getElementById('f-description').value = '';
        document.getElementById('f-impact').value = '';
        document.getElementById('f-technical').value = '';
        document.getElementById('f-policies').value = '';
        document.getElementById('f-recs').value = '';
        document.getElementById('f-owner').value = '';
        prioritySelect.value = '';
        priorityCustom.value = '';
        priorityTouched = false;
        evidenceInput.value = '';
        clearEvidencePreview();
        updatePriorityCustomVisibility();
        // Clear exception fields
        var excCheck = document.getElementById('f-exception');
        var excReasonWrap = document.getElementById('f-exception-reason-wrap');
        var excReason = document.getElementById('f-exception-reason');
        if (excCheck) excCheck.checked = false;
        if (excReasonWrap) excReasonWrap.style.display = 'none';
        if (excReason) excReason.value = '';
        prefillId();
      }

      // BL-42: remember where the user was in the findings list so save/cancel can put them back.
      // display:none on the inactive tab panel discards element scroll offsets, so restore explicitly.
      var editReturnView = null;
      var EDIT_RETURN_SCROLLERS = ['.findings-list-scroll', '.findings-detail-body', '.content-body'];

      function captureFindingsView() {
        var listTab = document.getElementById('tab-findings-list');
        if (!listTab || !listTab.classList.contains('active')) return null;   // editing started elsewhere: nothing to restore
        var view = { win: window.scrollY, els: [] };
        EDIT_RETURN_SCROLLERS.forEach(function(sel) {
          var el = document.querySelector(sel);
          if (el) view.els.push({ el: el, top: el.scrollTop });
        });
        return view;
      }

      // Back to the findings tab after an edit save/cancel. Filters, sort and page live in DOM/state and are
      // not touched; only scroll offsets (lost while the panel was hidden) are restored.
      export function returnToFindingsAfterEdit() {
        var view = editReturnView;
        editReturnView = null;
        switchToTab('tab-findings-list');
        if (!view) return;
        var restore = function() {
          view.els.forEach(function(o) { o.el.scrollTop = o.top; });
          window.scrollTo(0, view.win);
        };
        restore();
        requestAnimationFrame(restore);
      }

      export function startEditFinding(idx) {
        const f = state.findings[idx];
        editReturnView = captureFindingsView();   // overwrite: never keep a stale view from an earlier edit
        state.editingIndex = idx;

        const idField = document.getElementById('f-id');
        idField.value = f.id;
        idField.readOnly = false;
        document.getElementById('f-title').value = f.title;
        document.getElementById('f-severity').value = f.severity;
        document.getElementById('f-category').value = f.category || 'CSPM';
        document.getElementById('f-description').value = Array.isArray(f.description) ? f.description.join('\n') : f.description;
        document.getElementById('f-impact').value = Array.isArray(f.impact) ? f.impact.join('\n') : f.impact;
        document.getElementById('f-technical').value = Array.isArray(f.technical) ? f.technical.join('\n') : f.technical;
        document.getElementById('f-policies').value = Array.isArray(f.policies) ? f.policies.join('\n') : f.policies;
        document.getElementById('f-recs').value = Array.isArray(f.recs) ? f.recs.join('\n') : f.recs;
        document.getElementById('f-owner').value = f.owner || '';

        // Restore exception state
        var excCheck = document.getElementById('f-exception');
        var excReasonWrap = document.getElementById('f-exception-reason-wrap');
        var excReason = document.getElementById('f-exception-reason');
        if (excCheck) {
          var isExc = !!(f.exception && f.exception.active);
          excCheck.checked = isExc;
          if (excReasonWrap) excReasonWrap.style.display = isExc ? '' : 'none';
          if (excReason) excReason.value = (f.exception && f.exception.reason) || '';
        }

        const knownPriorities = ['', 'מיידי (0–7 ימים)', 'גבוהה (עד 30 ימים)', 'בינונית (30–60 ימים)', 'נמוכה (60–120 ימים)', 'למעקב'];
        if (knownPriorities.includes(f.priority)) {
          prioritySelect.value = f.priority;
          priorityCustom.value = '';
        } else if (f.priority) {
          prioritySelect.value = 'custom';
          priorityCustom.value = f.priority;
        } else {
          prioritySelect.value = '';
          priorityCustom.value = '';
        }
        // Lock auto-fill when editing a finding that already has a saved priority
        priorityTouched = !!f.priority;

        updatePriorityCustomVisibility();
        evidenceInput.value = '';
        var prevEvidence = f.evidence;
        if (Array.isArray(prevEvidence) && prevEvidence.length) {
          pendingEvidenceList = prevEvidence.slice();
          renderEvidencePreviews();
        } else if (prevEvidence && typeof prevEvidence === 'string') {
          pendingEvidenceList = [prevEvidence];
          renderEvidencePreviews();
        } else {
          clearEvidencePreview();
        }

        addBtn.textContent = t('עדכן ממצא');
        cancelEditBtn.style.display = 'inline-block';
        editState.textContent = tFormat('מצב: עריכת ממצא #{n}', { n: idx + 1 });

        // Scroll to form and focus title
        switchToTab('tab-finding-form');
        setTimeout(() => document.getElementById('f-title').focus(), 100);
      }

      export function getPriorityFromUI() {
        const selected = prioritySelect.value;
        if (selected === 'custom') {
          return priorityCustom.value.trim();
        }
        return selected;
      }

      // --- Resize evidence image to consistent dimensions ---
      const EVIDENCE_MAX_W = 800;
      const EVIDENCE_MAX_H = 500;

      export function resizeImage(dataUrl) {
        return new Promise(function(resolve) {
          var img = new Image();
          img.onload = function() {
            var w = img.width;
            var h = img.height;
            // Scale down to fit within max bounds, keep aspect ratio
            if (w > EVIDENCE_MAX_W || h > EVIDENCE_MAX_H) {
              var ratio = Math.min(EVIDENCE_MAX_W / w, EVIDENCE_MAX_H / h);
              w = Math.round(w * ratio);
              h = Math.round(h * ratio);
            }
            var canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            var ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/png'));
          };
          img.src = dataUrl;
        });
      }

      // --- Evidence: drag-drop, paste, preview (multiple images) ---
      let pendingEvidenceList = [];
      const dropZone = document.getElementById('evidence-drop-zone');
      const evidencePreview = document.getElementById('evidence-preview');

      export function renderEvidencePreviews() {
        if (!pendingEvidenceList.length) {
          evidencePreview.innerHTML = '';
          return;
        }
        var html = '';
        pendingEvidenceList.forEach(function(dataUrl, idx) {
          html += '<span class="evidence-thumb" style="display:inline-block;position:relative;margin-left:8px;margin-bottom:6px;">' +
            '<img src="' + dataUrl + '" alt="' + escapeHtml(tFormat('הוכחה {n}', { n: idx + 1 })) + '" style="max-width:120px;max-height:80px;border-radius:6px;border:1px solid var(--border);vertical-align:middle;">' +
            '<span class="clear-btn" data-evidence-idx="' + idx + '" style="position:absolute;top:-4px;right:-4px;background:var(--danger);color:#fff;border-radius:50%;width:18px;height:18px;font-size:11px;line-height:18px;text-align:center;cursor:pointer;">✕</span>' +
            '</span>';
        });
        evidencePreview.innerHTML = html;
        evidencePreview.querySelectorAll('.clear-btn[data-evidence-idx]').forEach(function(btn) {
          btn.addEventListener('click', function() {
            var idx = parseInt(this.getAttribute('data-evidence-idx'));
            pendingEvidenceList.splice(idx, 1);
            renderEvidencePreviews();
          });
        });
      }

      export function clearEvidencePreview() {
        pendingEvidenceList = [];
        evidencePreview.innerHTML = '';
        evidenceInput.value = '';
      }

      export function handleEvidenceFile(file) {
        if (!file || !file.type.startsWith('image/')) return;
        var reader = new FileReader();
        reader.onload = function(ev) {
          resizeImage(ev.target.result).then(function(resized) {
            pendingEvidenceList.push(resized);
            renderEvidencePreviews();
          });
        };
        reader.readAsDataURL(file);
      }

      // File input change
      evidenceInput.addEventListener('change', function() {
        if (this.files && this.files[0]) handleEvidenceFile(this.files[0]);
      });

      // Drag and drop
      dropZone.addEventListener('dragover', function(e) {
        e.preventDefault();
        this.classList.add('drag-over');
      });
      dropZone.addEventListener('dragleave', function() {
        this.classList.remove('drag-over');
      });
      dropZone.addEventListener('drop', function(e) {
        e.preventDefault();
        this.classList.remove('drag-over');
        var files = e.dataTransfer.files;
        if (files && files[0]) handleEvidenceFile(files[0]);
      });

      // Clipboard paste (Ctrl+V anywhere in the finding form)
      document.addEventListener('paste', function(e) {
        var items = (e.clipboardData || {}).items;
        if (!items) return;
        for (var i = 0; i < items.length; i++) {
          if (items[i].type.indexOf('image') !== -1) {
            e.preventDefault();
            handleEvidenceFile(items[i].getAsFile());
            return;
          }
        }
      });

      export function handleAddOrUpdateFinding() {
        const id          = document.getElementById('f-id').value.trim();
        const title       = document.getElementById('f-title').value.trim();
        const severity    = document.getElementById('f-severity').value;
        const category    = document.getElementById('f-category').value;
        const description = document.getElementById('f-description').value.trim();
        const impact      = document.getElementById('f-impact').value.trim();
        const technical   = splitLines(document.getElementById('f-technical').value);
        const policies    = splitLines(document.getElementById('f-policies').value);
        const recs        = splitLines(document.getElementById('f-recs').value);
        const priority    = getPriorityFromUI();
        const owner       = document.getElementById('f-owner').value.trim();

        if (!id || !title) {
          alert(t('מזהה וכותרת הם שדות חובה.'));
          return;
        }

        const readerNeeded = pendingEvidenceList.length;

        const applyFinding = () => {
          let wasEdit = false;
          let evidence = pendingEvidenceList.length ? pendingEvidenceList.slice() : [];

          if (!evidence.length && state.editingIndex !== null) {
            var prev = state.findings[state.editingIndex].evidence;
            evidence = Array.isArray(prev) ? prev : (prev ? [prev] : []);
          }

          const newFinding = {
            id,
            title,
            severity,
            category,
            description,
            impact,
            technical,
            policies,
            recs,
            priority,
            owner,
            evidence,
            exception: (function() {
              var excCheck = document.getElementById('f-exception');
              var excReason = document.getElementById('f-exception-reason');
              if (excCheck && excCheck.checked) {
                return { active: true, reason: (excReason ? excReason.value.trim() : '') };
              }
              return { active: false, reason: '' };
            })(),
            notes: state.editingIndex !== null ? (state.findings[state.editingIndex].notes || []) : []
          };

          // BL-12: the form has no fields for these, so carry them over from the finding being edited
          if (state.editingIndex !== null) {
            var prevF = state.findings[state.editingIndex] || {};
            if (prevF._sourceSubscription) newFinding._sourceSubscription = prevF._sourceSubscription;
            if (prevF._sourceSubscriptions) newFinding._sourceSubscriptions = prevF._sourceSubscriptions; // BL-31
            if (prevF._pipelineScan) newFinding._pipelineScan = true; // BL-31
            if (prevF._ruleKey) newFinding._ruleKey = prevF._ruleKey; // BL-24
            if (prevF._matchedLoosely && newFinding.exception.active) newFinding._matchedLoosely = true; // BL-24
            if (newFinding.exception.active) {
              // still excepted: a temp exception stays temp (reason unchanged semantics); a newly ticked one is permanent
              if (prevF.exception && prevF.exception.active && prevF.exception.source) {
                newFinding.exception.source = prevF.exception.source;
              }
              // BL-23: editing other fields must not silently turn an acknowledgement back into a plain exclusion
              if (prevF.exception && prevF.exception.active && prevF.exception.kind === 'acknowledge') {
                newFinding.exception.kind = 'acknowledge';
              }
            } else if (prevF._wasTempActioned) {
              newFinding._wasTempActioned = true;
              if (prevF._tempActionReason) newFinding._tempActionReason = prevF._tempActionReason;
            }
          }

          if (state.editingIndex === null) {
            state.findings.push(newFinding);
            showToast(tFormat('נוסף ממצא {id}. סה״כ: {n}', { id: newFinding.id, n: state.findings.length }), 'success');
          } else {
            state.findings[state.editingIndex] = newFinding;
            showToast(tFormat('עודכן ממצא {id}', { id: newFinding.id }), 'success');
            resetEditState();
            wasEdit = true;
          }

          clearFindingForm();
          renderFindingsTable();

          if (wasEdit) {
            // BL-42: land back on the findings list; refresh the open detail pane (it still shows the old data)
            if (state.selectedFindingIndex !== null && state.findings[state.selectedFindingIndex]) {
              showFindingDetail(state.selectedFindingIndex);
            }
            returnToFindingsAfterEdit();
            return;
          }

          // Auto-focus title for quick next entry
          setTimeout(() => document.getElementById('f-title').focus(), 100);
        };

        applyFinding();
      }

      addBtn.addEventListener('click', handleAddOrUpdateFinding);

      cancelEditBtn.addEventListener('click', function() {
        var wasEditing = state.editingIndex !== null;
        resetEditState();
        if (wasEditing) returnToFindingsAfterEdit();   // BL-42
      });

      // Sort state.findings dropdown
      var sortBtn = document.getElementById('btn-sort-severity');
      var sortMenu = document.getElementById('sort-menu');
      if (sortBtn && sortMenu) {
        sortBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          sortMenu.style.display = sortMenu.style.display === 'none' ? 'block' : 'none';
        });
        document.addEventListener('click', function() { sortMenu.style.display = 'none'; });
        sortMenu.querySelectorAll('[data-sort-by]').forEach(function(item) {
          item.addEventListener('click', function() {
            var col = item.getAttribute('data-sort-by');
            if (state.findingsSortState.col === col) {
              state.findingsSortState.dir = state.findingsSortState.dir === 'asc' ? 'desc' : 'asc';
            } else {
              state.findingsSortState.col = col;
              state.findingsSortState.dir = 'asc';
            }
            state.findingsPageState.page = 0;
            renderFindingsTable();
            sortMenu.style.display = 'none';
          });
        });
      }

      // Page size selector for state.findings table
      var findingsPageSizeStatic = document.getElementById('findings-page-size-static');
      if (findingsPageSizeStatic) {
        findingsPageSizeStatic.addEventListener('change', function() {
          state.findingsPageState.pageSize = parseInt(this.value);
          state.findingsPageState.page = 0;
          renderFindingsTable();
        });
      }

      // More actions dropdown toggle
      var moreActionsBtn = document.getElementById('btn-more-actions');
      var moreActionsMenu = document.getElementById('findings-more-menu');
      if (moreActionsBtn && moreActionsMenu) {
        moreActionsBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          moreActionsMenu.style.display = moreActionsMenu.style.display === 'none' ? 'block' : 'none';
        });
        document.addEventListener('click', function() {
          moreActionsMenu.style.display = 'none';
        });
        moreActionsMenu.addEventListener('click', function() {
          moreActionsMenu.style.display = 'none';
        });
      }

      // Menu batch delete (from ⋮ dropdown)
      var menuBatchDelete = document.getElementById('menu-batch-delete');
      if (menuBatchDelete) {
        menuBatchDelete.addEventListener('click', function() {
          var indices = getSelectedFindingIndices().sort(function(a, b) { return b - a; });
          if (!indices.length) {
            showToast(t('לא נבחרו ממצאים'), 'warning');
            return;
          }
          confirmBatchDelete(indices.length).then(function(yes) {
            if (!yes) return;
            indices.forEach(function(idx) {
              saveToProductMemory(state.findings[idx], 'deleted', (state.findings[idx].exception && state.findings[idx].exception.reason) || '');
              state.findings.splice(idx, 1);
            });
            state.editingIndex = null;
            renderFindingsTable();
            autoSave();
            showToast(countPhrase(indices.length, '1 ממצאים נמחקו', '{n} ממצאים נמחקו'), 'info');
            promptReorderAfterDelete();
          });
        });
      }

      // Clear all state.findings
      document.getElementById('btn-clear-all-findings').addEventListener('click', function() {
        if (!state.findings.length) return;
        styledConfirm(tFormat('למחוק את כל {n} הממצאים?', { n: state.findings.length }), {
          icon: '🗑️', title: t('מחיקת כל הממצאים'), confirmText: t('מחק הכל'), cancelText: t('ביטול'), danger: true
        }).then(function(yes) {
          if (!yes) return;
          state.findings.length = 0;
          resetEditState();
          renderFindingsTable();
          prefillId();
          statusMsg.textContent = t('כל הממצאים נמחקו.');
        });
      });

      // AI enrich all state.findings
      document.getElementById('btn-ai-enrich-all').addEventListener('click', function() {
        if (!state.findings.length) {
          showToast(t('אין ממצאים לשיפור'), 'warning');
          return;
        }
        // Filter out state.findings that already have an AI summary
        var toEnrich = state.findings.filter(function(f) {
          if (!f.recs || !f.recs.length) return false;
          if (f.recs[0] && f.recs[0].indexOf('🤖') === 0) return false;
          if (f.recs.length === 1 && f.recs[0].indexOf('לטפל בממצא') === 0) return false;
          return true;
        });
        if (!toEnrich.length) {
          showToast(t('כל הממצאים כבר כוללים סיכום AI'), 'info');
          return;
        }
        enrichFindingsWithAiSummaries(toEnrich);
      });

      // AI enrich selected state.findings (same pattern as btn-ai-enrich-all but for selection)
      var _btnAiEnrichSelected = document.getElementById('btn-ai-enrich-selected');
      if (_btnAiEnrichSelected) {
        _btnAiEnrichSelected.addEventListener('click', function() {
          var indices = getSelectedFindingIndices();
          if (!indices.length) {
            showToast(t('לא נבחרו ממצאים'), 'warning');
            return;
          }
          var selected = indices.map(function(idx) { return state.findings[idx]; });
          var toEnrich = selected.filter(function(f) {
            if (!f.recs || !f.recs.length) return false;
            if (f.recs[0] && f.recs[0].indexOf('🤖') === 0) return false;
            if (f.recs.length === 1 && f.recs[0].indexOf('לטפל בממצא') === 0) return false;
            return true;
          });
          if (!toEnrich.length) {
            showToast(t('הממצאים הנבחרים כבר כוללים סיכום AI'), 'info');
            return;
          }
          enrichFindingsWithAiSummaries(toEnrich);
        });
      }

      // Detect duplicates
      var _btnDetectDuplicates = document.getElementById('btn-detect-duplicates');
      if (_btnDetectDuplicates) {
        _btnDetectDuplicates.addEventListener('click', function() {
          if (!ProductsPanel.selectedProduct || !ProductsPanel.selectedProduct.id) {
            showToast(t('לא נבחר מוצר פעיל. שמור גרסה תחילה.'), 'warning');
            return;
          }
          if (!state.findings.length) {
            showToast(t('אין ממצאים לבדיקה'), 'warning');
            return;
          }
          detectDuplicates(ProductsPanel.selectedProduct.id);
        });
      }

      // Clear form
      document.getElementById('btn-clear-form').addEventListener('click', function() {
        resetEditState();
        statusMsg.textContent = t('הטופס נוקה.');
      });

      // Build a dynamic filename from client name, cloud, env stages, and report date
      export function buildFilename(ext) {
        var sanitize = function(v) { return (v || '').trim().replace(/[^\w\u0590-\u05FF\s-]/g, '').replace(/\s+/g, '_'); };
        var client = sanitize(document.getElementById('report-client').value);
        var cloud  = sanitize((document.getElementById('report-cloud')?.value) || '');
        var envStages = [...document.querySelectorAll('input[name="report-env-stage"]:checked')].map(function(cb) { return cb.value; }).join('-');
        var date = getDateAsDDMMYYYY().replace(/\//g, '-');
        var parts = ['cspm_report'];
        if (client) parts.push(client);
        if (cloud) parts.push(cloud);
        if (envStages) parts.push(envStages);
        if (date) parts.push(date);
        return parts.join('_') + '.' + ext;
      }

      // --- Cover image: preload default + custom upload ---
      var coverImageDataUrl = '';
      var defaultCoverImageDataUrl = '';

      fetch('/assets/cover.png')
        .then(function(r) { if (r.ok) return r.blob(); throw new Error('no cover'); })
        .then(function(blob) {
          return new Promise(function(resolve) {
            var reader = new FileReader();
            reader.onload = function() { resolve(reader.result); };
            reader.readAsDataURL(blob);
          });
        })
        .then(function(dataUrl) {
          defaultCoverImageDataUrl = dataUrl;
          if (!coverImageDataUrl) coverImageDataUrl = dataUrl;
        })
        .catch(function() { /* no cover image — that's fine */ });

      // Custom cover image upload
      var coverImageInput = document.getElementById('report-cover-image');
      var coverImagePreview = document.getElementById('cover-image-preview');

      export function showCoverPreview(dataUrl) {
        coverImageDataUrl = dataUrl;
        coverImagePreview.innerHTML =
          '<img src="' + dataUrl + '" alt="' + escapeHtml(t('תצוגה מקדימה של תמונת שער')) + '" style="max-width:300px;max-height:180px;border-radius:8px;border:1px solid var(--border);">' +
          '<span class="clear-btn" id="clear-cover-image">' + escapeHtml(t('✕ חזור לברירת מחדל')) + '</span>';
        document.getElementById('clear-cover-image').addEventListener('click', function() {
          coverImageDataUrl = defaultCoverImageDataUrl;
          coverImagePreview.innerHTML = '';
          coverImageInput.value = '';
        });
      }

      export function resetCoverImage() {
        coverImageDataUrl = defaultCoverImageDataUrl;
        if (coverImagePreview) coverImagePreview.innerHTML = '';
        if (coverImageInput) coverImageInput.value = '';
      }

      coverImageInput.addEventListener('change', function() {
        var file = this.files[0];
        if (!file || !file.type.startsWith('image/')) return;
        var reader = new FileReader();
        reader.onload = function(ev) {
          showCoverPreview(ev.target.result);
        };
        reader.readAsDataURL(file);
      });

      export function countSeverity(key) {
        return state.findings.filter(f => f.severity === key).length;
      }

      // --- Risk score calculation ---
      export function calcRiskScore() {
        var weights = { critical: 10, high: 7, medium: 4, low: 1, info: 0 };
        var total = 0;
        // Any active exception scores zero: legacy 'exclude' (kept in the PDF) and 'acknowledge' (hidden from it).
        var scored = state.findings.filter(function(f) { return !(f.exception && f.exception.active); });
        var maxPossible = scored.length * 10;
        scored.forEach(function(f) {
          total += weights[f.severity] || 0;
        });
        if (!scored.length) return { score: 0, percent: 0, label: '—', level: '' };
        var percent = Math.round((total / maxPossible) * 100);
        var label, level;
        if (percent >= 75) { label = 'קריטית'; level = 'critical'; }
        else if (percent >= 50) { label = 'גבוהה'; level = 'high'; }
        else if (percent >= 25) { label = 'בינונית'; level = 'medium'; }
        else { label = 'נמוכה'; level = 'low'; }
        return { score: total, percent: percent, label: label, level: level };
      }

      export { escapeHtml };

      export function linesToListHtml(text) {
        const lines = splitLines(text);
        if (!lines.length) return '';
        return '<ul>' + lines.map(l => '<li>' + escapeHtml(l) + '</li>').join('') + '</ul>';
      }

      export function buildSeverityChartSvg(counts, labelOverrides) {
        // counts = { critical: N, high: N, medium: N, low: N, info: N }
        var colors = { critical: '#b91c1c', high: '#ef4444', medium: '#f97316', low: '#22c55e', info: '#6b7280' };
        var labels = labelOverrides || { critical: 'קריטי', high: 'גבוה', medium: 'בינוני', low: 'נמוך', info: 'מידע' };
        var total = 0;
        var slices = [];
        ['critical', 'high', 'medium', 'low', 'info'].forEach(function(k) {
          var n = counts[k] || 0;
          if (n > 0) slices.push({ key: k, count: n, color: colors[k], label: labels[k] });
          total += n;
        });
        if (total === 0) return '';

        // Build SVG pie chart (pie only, no legend inside SVG)
        var cx = 100, cy = 100, r = 80;
        var angle = -Math.PI / 2;
        var paths = '';
        slices.forEach(function(s) {
          var sweep = (s.count / total) * 2 * Math.PI;
          var x1 = cx + r * Math.cos(angle);
          var y1 = cy + r * Math.sin(angle);
          var x2 = cx + r * Math.cos(angle + sweep);
          var y2 = cy + r * Math.sin(angle + sweep);
          var large = sweep > Math.PI ? 1 : 0;
          paths += '<path d="M' + cx + ',' + cy + ' L' + x1.toFixed(2) + ',' + y1.toFixed(2) +
            ' A' + r + ',' + r + ' 0 ' + large + ',1 ' + x2.toFixed(2) + ',' + y2.toFixed(2) +
            ' Z" fill="' + s.color + '"/>';
          angle += sweep;
        });

        // HTML legend beside the chart
        var legendItems = '';
        slices.forEach(function(s) {
          legendItems += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">' +
            '<span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:' + s.color + ';flex-shrink:0;"></span>' +
            '<span style="font-size:13px;color:#333;font-family:Arial;">' + s.label + ' (' + s.count + ')</span>' +
            '</div>';
        });

        return '<div style="display:flex;align-items:center;justify-content:center;gap:30px;margin:16px 0;">' +
          '<svg width="200" height="200" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">' +
          paths + '</svg>' +
          '<div style="display:flex;flex-direction:column;">' + legendItems + '</div>' +
          '</div>';
      }

      // --- i18n for report output ---
      var i18n = {
        he: {
          dir: 'rtl', lang: 'he',
          toc: 'תוכן עניינים',
          execSummary: '1. תקציר מנהלים',
          riskLabel: 'הערכת סיכון כללית',
          riskScoreLabel: 'ציון סיכון מחושב',
          riskScoreSuffix: '— מבוסס על התפלגות חומרת הממצאים.',
          scopeMethod: '2. תחום הבדיקה ומתודולוגיה',
          scopeTitle: '2.1 תחום בדיקה',
          scopeText: 'הבדיקה בוצעה על גבי חשבונות הענן / מנויים / פרויקטים כפי שסוכם עם הלקוח. נכללו שירותי IaaS / PaaS רלוונטיים, לרבות סביבת Prod ו/או Non-Prod בהתאם להיקף שסוכם.',
          toolsTitle: '2.2 כלי בדיקה',
          toolsText: 'הבדיקה התבססה על כלי CSPM / CNAPP של הארגון, בשילוב בדיקות ידניות והצלבת מידע עם מסמכי מדיניות ותצורה קיימים.',
          methodTitle: '2.3 מתודולוגיית עבודה',
          methodItems: ['איסוף ממצאים מהמערכת (Alerts / Issues / Misconfigurations).','קיבוץ ממצאים לפי חומרה, שירות וסביבה.','וולידציה של ממצאים קריטיים ואיתור False Positive.','גיבוש המלצות לתיקון, הגדרת עדיפויות ותכנית טיפול.'],
          findingsSummary: '4. סיכום ממצאים לפי רמת חומרה',
          findingsSummaryText: 'הטבלה להלן מסכמת את כמות הממצאים שנמצאו לפי רמת חומרה.',
          sevHeader: 'רמת חומרה', countHeader: 'מספר ממצאים', notesHeader: 'הערות',
          critical: 'קריטי', high: 'גבוה', medium: 'בינוני', low: 'נמוך', info: 'מידע',
          critNote: 'חשיפה ישירה, הרשאות יתר, פגיעה חמורה זמינות/סודיות.',
          highNote: 'תצורות לא מאובטחות משמעותית, סיכון מוגבר לדליפה/השבתה.',
          medNote: 'Best Practices לא מיושמים במלואם, פוטנציאל להחמרת סיכון.',
          lowNote: 'שיפורי הקשחה ותפעול שאינם דחופים.',
          infoNote: 'מידע לתכנון עתידי (End of Support, המלצות לשדרוג וכד\').',
          keyTopics: '4.1 נושאי מפתח',
          catBreakdown: '4.2 פילוח לפי קטגוריה',
          catHeader: 'קטגוריה', totalHeader: 'סה"כ',
          detailedFindings: '5. ממצאים עיקריים',
          detailedFindingsText: 'להלן כרטיסי הממצאים שנכללים בדו"ח זה, כפי שנאספו במערכת ואושרו לאחר בדיקה ידנית.',
          noFindings: 'לא נוספו ממצאים.',
          findingDesc: 'תיאור הממצא', findingImpact: 'השפעה עסקית / סיכון',
          findingTech: 'פרטים טכניים', findingPolicies: 'חוקים / מדיניות רלוונטיים',
          findingRecs: 'המלצות', findingPriority: 'עדיפות טיפול',
          findingEvidence: 'הוכחות ממצא',
          evidenceText: 'צילומי מסך / הוכחות טכניות כפי שצורפו בבדיקה. לחץ על תמונה להגדלה.',
          noTech: 'לא סופקו פרטים טכניים.', noPolicies: 'לא סומנו מדיניות / תקנים.',
          noRecs: 'לא סופקו המלצות.', noPriority: 'לא הוגדרה עדיפות טיפול.',
          recommendations: '6. המלצות ותכנית טיפול',
          recsText: 'סעיף זה מרכז את הממצאים בטבלת עבודה, לצורך מעקב אחר סטטוס סגירה ובעלות.',
          colId: 'מזהה ממצא', colDesc: 'תיאור קצר', colSev: 'חומרה', colOwner: 'בעלים', colDue: 'יעד סגירה', colStatus: 'סטטוס',
          ownerPlaceholder: 'Owner / Team', statusOpen: 'פתוח',
          appendix: 'נספח א\' – מיפוי ממצאים למדיניות / תקנים',
          appendixText: 'הנספח ממפה כל ממצא למרכיבים רלוונטיים במדיניות הארגונית ו/או תקנים חיצוניים.',
          colPolicy: 'מדיניות ארגונית / סעיף', colFramework: 'תקן / Framework', colNotes: 'הערות',
          findingIdLabel: 'מזהה ממצא',
          coverSubtitle: 'בדיקת מצב אבטחה, תצורה ועמידה במדיניות בסביבת הענן הארגונית',
          clientLabel: 'שם הלקוח', cloudLabel: 'ענן', envLabel: 'סביבת בדיקה', rangeLabel: 'טווח הבדיקה',
          consultantLabel: 'יועץ / גורם מבצע', dateLabel: 'תאריך דו"ח', versionLabel: 'גרסת דו"ח',
          reportDateFooter: 'תאריך הדו"ח',
          defaultExecSummary: 'הדו"ח מסכם את מצב ה-POSTURE בסביבת הענן שנבדקה, לרבות ממצאים קריטיים, תרחישי סיכון מרכזיים והערכת סיכון כללית.',
          defaultKeyTopics: 'ניתן להרחיב נושאי מפתח כגון IAM, חשיפה לאינטרנט, הצפנה, רשתות, Kubernetes ועוד.',
          image: 'תמונה', images: 'תמונות',
        },
        en: {
          dir: 'ltr', lang: 'en',
          toc: 'Table of Contents',
          execSummary: '1. Executive Summary',
          riskLabel: 'Overall Risk Assessment',
          riskScoreLabel: 'Calculated Risk Score',
          riskScoreSuffix: '— based on severity distribution of state.findings.',
          scopeMethod: '2. Scope & Methodology',
          scopeTitle: '2.1 Scope',
          scopeText: 'The assessment was performed on cloud accounts / subscriptions / projects as agreed with the client. Relevant IaaS / PaaS services were included, covering Prod and/or Non-Prod environments per the agreed scope.',
          toolsTitle: '2.2 Assessment Tools',
          toolsText: 'The assessment leveraged the organization\'s CSPM / CNAPP tools, combined with manual checks and cross-referencing with existing policy and configuration documents.',
          methodTitle: '2.3 Methodology',
          methodItems: ['Collect state.findings from the platform (Alerts / Issues / Misconfigurations).','Group state.findings by severity, service, and environment.','Validate critical state.findings and identify False Positives.','Formulate remediation recommendations, set priorities, and build a treatment plan.'],
          findingsSummary: '4. Findings Summary by Severity',
          findingsSummaryText: 'The table below summarizes the number of state.findings by severity level.',
          sevHeader: 'Severity', countHeader: 'Count', notesHeader: 'Notes',
          critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info',
          critNote: 'Direct exposure, excessive permissions, severe impact on availability/confidentiality.',
          highNote: 'Significantly insecure configurations, increased risk of breach/outage.',
          medNote: 'Best practices not fully implemented, potential for risk escalation.',
          lowNote: 'Hardening and operational improvements, not urgent.',
          infoNote: 'Informational for future planning (End of Support, upgrade recommendations, etc.).',
          keyTopics: '4.1 Key Topics',
          catBreakdown: '4.2 Category Breakdown',
          catHeader: 'Category', totalHeader: 'Total',
          detailedFindings: '5. Detailed Findings',
          detailedFindingsText: 'Below are the finding cards included in this report, as collected and validated.',
          noFindings: 'No state.findings added.',
          findingDesc: 'Description', findingImpact: 'Business Impact / Risk',
          findingTech: 'Technical Details', findingPolicies: 'Policies / Standards',
          findingRecs: 'Recommendations', findingPriority: 'Remediation Priority',
          findingEvidence: 'Evidence',
          evidenceText: 'Screenshots / technical evidence as attached during the assessment. Click to enlarge.',
          noTech: 'No technical details provided.', noPolicies: 'No policies / standards tagged.',
          noRecs: 'No recommendations provided.', noPriority: 'No remediation priority set.',
          recommendations: '6. Recommendations & Treatment Plan',
          recsText: 'This section consolidates state.findings into a work table for tracking closure status and ownership.',
          colId: 'Finding ID', colDesc: 'Description', colSev: 'Severity', colOwner: 'Owner', colDue: 'Target Date', colStatus: 'Status',
          ownerPlaceholder: 'Owner / Team', statusOpen: 'Open',
          appendix: 'Appendix A – Findings to Policy Mapping',
          appendixText: 'This appendix maps each finding to relevant organizational policy and/or external standards.',
          colPolicy: 'Organizational Policy', colFramework: 'Standard / Framework', colNotes: 'Notes',
          findingIdLabel: 'Finding ID',
          coverSubtitle: 'Cloud Security Posture Assessment – Configuration, Compliance & Risk Analysis',
          clientLabel: 'Client', cloudLabel: 'Cloud', envLabel: 'Environment', rangeLabel: 'Assessment Period',
          consultantLabel: 'Consultant', dateLabel: 'Report Date', versionLabel: 'Version',
          reportDateFooter: 'Report Date',
          defaultExecSummary: 'This report summarizes the security posture of the assessed cloud environment, including critical state.findings, key risk scenarios, and an overall risk assessment.',
          defaultKeyTopics: 'Key topics may include IAM, internet exposure, encryption, networking, Kubernetes, and more.',
          image: 'image', images: 'images',
        }
      };

      // Strips common Markdown syntax from a string, producing plain text safe
      // for escapeHtml() and PDF rendering.  No HTML tags are emitted — only
      // plain characters — so this must run BEFORE escapeHtml().
      // keepLinks: leave [text](url) for linkifyText() (the clickable read-only renders); otherwise → "text (url)".
      function stripMarkdown(text, keepLinks) {
        if (typeof text !== 'string') return text;
        return (keepLinks ? text : text
          // [link text](url) → link text (url)
          .replace(/\[([^\]]*)\]\(([^)]*)\)/g, function(_, linkText, url) { return linkText + ' (' + url + ')'; }))
          // **bold** → bold (process before single * to avoid partial match)
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          // *italic* → italic
          .replace(/\*([^*]+)\*/g, '$1')
          // `code` → code (strip backticks)
          .replace(/`([^`]+)`/g, '$1');
      }

      export function buildReportHtml({ isDraft = false, severitySort = false } = {}) {
        // BL-23: acknowledged findings are omitted from the PDF entirely (cards, TOC, counts, tables).
        // Excluded findings (exception.kind absent/'exclude' = legacy exception) render exactly as before.
        const reportFindings = state.findings.filter(function(f) { return !isAcknowledgedFinding(f); });
        function countRF(key) { return reportFindings.filter(function(f) { return f.severity === key; }).length; }
        const lang = document.getElementById('report-lang').value || 'he';
        const t = i18n[lang] || i18n.he;
        const client          = document.getElementById('report-client').value.trim();
        const subscriptionIds = document.getElementById('report-subscription-ids').value.trim();
        const cloud           = (document.getElementById('report-cloud')?.value || '').trim();
        const env             = [...document.querySelectorAll('input[name="report-env-stage"]:checked')].map(cb => cb.value).join(', ');
        const range       = document.getElementById('report-range').value.trim();
        const consultant  = document.getElementById('report-consultant').value.trim();
        const reportDate  = getDateAsDDMMYYYY();
        const reportRisk  = document.getElementById('report-risk').value.trim();
        const execSummary = document.getElementById('report-exec-summary').value.trim();
        const keyTopics   = document.getElementById('report-key-topics').value;
        const teamName    = document.getElementById('report-team-name').value.trim() || 'CSPM Report';
        const orgName     = document.getElementById('report-org-name').value.trim();
        const footerText  = document.getElementById('report-footer-text').value.trim();
        const coverNote   = document.getElementById('report-cover-note').value.trim() || 'מסמך זה מסכם את ממצאי בדיקת האבטחה כפי שאותרו, כולל ניתוח סיכונים והמלצות לטיפול.';
        const reportVersion = document.getElementById('report-version').value.trim();

        const critCount  = countRF('critical');
        const highCount  = countRF('high');
        const medCount   = countRF('medium');
        const lowCount   = countRF('low');
        const infoCount  = countRF('info');
        const riskScore  = calcRiskScore();

        // Exception counts per severity (for summary table annotation)
        function countExcBySeverity(key) {
          return reportFindings.filter(function(f){ return f.severity === key && f.exception && f.exception.active; }).length;
        }
        const critExc = countExcBySeverity('critical');
        const highExc = countExcBySeverity('high');
        const medExc  = countExcBySeverity('medium');
        const lowExc  = countExcBySeverity('low');

        // ── Sorting and grouping logic ──
        var sortedFindings = reportFindings.slice();
        var findingsByCategory = {};
        var findingsBySeverity = {};
        var exceptedFindings = [];

        if (severitySort) {
          // Severity-sort mode: separate excepted findings, group non-excepted by severity
          var nonExcepted = [];
          sortedFindings.forEach(function(f) {
            if (f.exception && f.exception.active) {
              exceptedFindings.push(f);
            } else {
              nonExcepted.push(f);
            }
          });

          // Group non-excepted findings by severity
          var _sevOrder = { critical: 1, high: 2, medium: 3, low: 4, info: 5 };
          ['critical', 'high', 'medium', 'low', 'info'].forEach(function(sev) {
            findingsBySeverity[sev] = nonExcepted.filter(function(f) { return f.severity === sev; });
            // Within each severity tier, sort alphabetically by category
            findingsBySeverity[sev].sort(function(a, b) {
              var catA = (a.category || 'CSPM').toLowerCase();
              var catB = (b.category || 'CSPM').toLowerCase();
              if (catA < catB) return -1;
              if (catA > catB) return 1;
              return 0;
            });
          });

          // For the category-severity matrix, we still need findingsByCategory (all findings)
          sortedFindings.forEach(function(f) {
            var cat = f.category || 'CSPM';
            if (!findingsByCategory[cat]) findingsByCategory[cat] = [];
            findingsByCategory[cat].push(f);
          });
        } else {
          // Category mode: apply current UI sort order before grouping
          if (state.findingsSortState.col) {
            var _sevOrder = { critical: 1, high: 2, medium: 3, low: 4, info: 5 };
            sortedFindings.sort(function(a, b) {
              var va, vb;
              var col = state.findingsSortState.col;
              if (col === 'id') { va = a.id || ''; vb = b.id || ''; }
              else if (col === 'category') { va = a.category || ''; vb = b.category || ''; }
              else if (col === 'title') { va = (a.title || '').toLowerCase(); vb = (b.title || '').toLowerCase(); }
              else if (col === 'severity') { va = _sevOrder[a.severity] || 9; vb = _sevOrder[b.severity] || 9; }
              else if (col === 'owner') { va = (a.owner || '').toLowerCase(); vb = (b.owner || '').toLowerCase(); }
              else { va = ''; vb = ''; }
              if (va < vb) return state.findingsSortState.dir === 'asc' ? -1 : 1;
              if (va > vb) return state.findingsSortState.dir === 'asc' ? 1 : -1;
              return 0;
            });
          }

          // Group by category
          sortedFindings.forEach(function(f) {
            var cat = f.category || 'CSPM';
            if (!findingsByCategory[cat]) findingsByCategory[cat] = [];
            findingsByCategory[cat].push(f);
          });
        }

        // Build category-severity matrix for dashboard
        var catKeys = Object.keys(findingsByCategory);
        var catMatrixHtml = '';
        if (catKeys.length > 0) {
          catMatrixHtml = '<table class="report-table"><thead><tr><th>' + t.catHeader + '</th><th>' + t.critical + '</th><th>' + t.high + '</th><th>' + t.medium + '</th><th>' + t.low + '</th><th>' + t.info + '</th><th>' + t.totalHeader + '</th></tr></thead><tbody>';
          catKeys.forEach(function(cat) {
            var items = findingsByCategory[cat];
            var c = items.filter(function(f){return f.severity==='critical';}).length;
            var h = items.filter(function(f){return f.severity==='high';}).length;
            var m = items.filter(function(f){return f.severity==='medium';}).length;
            var l = items.filter(function(f){return f.severity==='low';}).length;
            var inf = items.filter(function(f){return f.severity==='info';}).length;
            catMatrixHtml += '<tr><td>' + escapeHtml(cat + ' – ' + (categoryMap[cat]||cat)) + '</td><td>' + c + '</td><td>' + h + '</td><td>' + m + '</td><td>' + l + '</td><td>' + inf + '</td><td>' + items.length + '</td></tr>';
          });
          catMatrixHtml += '</tbody></table>';
        }

        // Severity text in current report language
        function sevText(key) {
          return t[key] || (state.severityMap[key] || {}).text || key;
        }

        // ── Helper function to build a single finding card ──
        function buildFindingCard(f) {
          const sev = state.severityMap[f.severity] || state.severityMap.medium;
          const anchorId = makeFindingAnchorId(f.id);

          const liDir = text => /^[a-zA-Z]/.test((text || '').replace(/^[^a-zA-Z֐-׿]+/, '')) ? 'dir="ltr" style="text-align:left;"' : '';

          // Technical details: the Reference line(s) are never cut by the 12-item cap and the "full details" notes carry
          // the Reference URL as a link (report-technical.js)
          const technicalHtml = technicalListHtml(f.technical, {
            strip: text => stripMarkdown(text, true), liDir, empty: `<p class="muted">${t.noTech}</p>`
          });

          const policyHtml = f.policies.length
            ? `<ul class="tag-list">${f.policies.slice(0, 4).map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
            : `<p class="muted">${t.noPolicies}</p>`;

          const recHtml = f.recs.length
            ? `<ul>${f.recs.map(r => `<li ${liDir(r)}>${linkifyText(stripMarkdown(r, true), { mode: 'report' })}</li>`).join('')}</ul>`
            : `<p class="muted">${t.noRecs}</p>`;

          const priorityHtml = f.priority
            ? `<p><strong>${escapeHtml(f.priority)}</strong></p>`
            : `<p class="muted">${t.noPriority}</p>`;

          var evidenceArr = Array.isArray(f.evidence) ? f.evidence : (f.evidence ? [f.evidence] : []);
          // Filter out invalid data URLs for security
          evidenceArr = evidenceArr.filter(function(ev) { return isValidDataUrl(ev); });
          const evidenceHtml = evidenceArr.length
            ? `
               <div class="finding-section-title">${t.findingEvidence} (${evidenceArr.length} ${evidenceArr.length === 1 ? t.image : t.images})</div>
               <p class="muted">${t.evidenceText}</p>
               ${evidenceArr.map(function(ev, ei) { return '<div style="width:800px; max-width:100%; margin-top:8px;"><img src="' + sanitizeDataUrl(ev) + '" alt="Evidence ' + (ei+1) + '" class="evidence-img" style="width:100%; height:auto; border:1px solid #ccc; border-radius:4px; display:block; cursor:pointer;" onclick="document.getElementById(\'lightbox-overlay\').style.display=\'flex\'; document.getElementById(\'lightbox-img\').src=this.src;"></div>'; }).join('')}
              `
            : '';

          // Each card gets its own .page-section.finding-page section so the
          // card-splitter in pdf_service.py (card.closest('.finding-page') →
          // parentSection.remove()) removes only THIS card, not all siblings.
          return `
    <section class="page-section finding-page">
      <div class="finding-wrap">
      <div class="finding-card${(f.exception && f.exception.active) ? ' finding-card-exception' : ''}" id="${anchorId}">
        <div class="finding-header">
          <div>
            <div class="finding-title">${escapeHtml(f.title)}</div>
            <div class="finding-id">${t.findingIdLabel}: ${escapeHtml(f.id)}</div>
          </div>
          <div class="severity-badge ${sev.class}">${sevText(f.severity)}</div>
        </div>

        ${(f.exception && f.exception.active) ? `
        <div class="exception-banner-pdf">
          ⚠ ממצא מוחרג — אושר כחריגה מדיניות
          ${f.exception.reason ? '<div class="exception-reason-pdf">' + escapeHtml(f.exception.reason) + '</div>' : ''}
        </div>` : ''}

        <div class="finding-section-title">${t.findingDesc}</div>
        ${Array.isArray(f.description)
          ? (f.description.length ? '<ul>' + f.description.map(d => '<li>' + linkifyText(stripMarkdown(d, true), { mode: 'report' }) + '</li>').join('') + '</ul>' : '<p></p>')
          : '<p>' + linkifyText(stripMarkdown(f.description, true), { mode: 'report' }) + '</p>'}

        <div class="finding-section-title">${t.findingImpact}</div>
        ${Array.isArray(f.impact)
          ? (f.impact.length ? '<ul>' + f.impact.map(d => '<li>' + linkifyText(stripMarkdown(d, true), { mode: 'report' }) + '</li>').join('') + '</ul>' : '<p></p>')
          : '<p>' + linkifyText(stripMarkdown(f.impact, true), { mode: 'report' }) + '</p>'}

        <div class="detail-box">
          <div class="finding-section-title">${t.findingTech}</div>
          ${technicalHtml}
        </div>

        <div class="detail-box">
          <div class="finding-section-title">${t.findingPolicies}</div>
          ${policyHtml}
        </div>

        <div class="finding-section-title">${t.findingRecs}</div>
        ${recHtml}

        <div class="finding-section-title">${t.findingPriority}</div>
        ${priorityHtml}
        ${evidenceHtml}
      </div>
      </div>
    </section>
`;
        }

        // ── Build findings sections (category-based or severity-based) ──
        var findingsCategorySections = '';

        if (severitySort) {
          // Severity-based sections
          var severityLabels = {
            critical: 'ממצאים קריטיים',
            high: 'ממצאים בחומרה גבוהה',
            medium: 'ממצאים בחומרה בינונית',
            low: 'ממצאים בחומרה נמוכה',
            info: 'ממצאים מידעיים'
          };

          ['critical', 'high', 'medium', 'low', 'info'].forEach(function(sev) {
            var sevFindings = findingsBySeverity[sev];
            if (sevFindings && sevFindings.length > 0) {
              var cardsHtml = sevFindings.map(buildFindingCard).join('');
              findingsCategorySections += `
    <div class="finding-severity-header">
      <h2>${severityLabels[sev]} (${sevFindings.length})</h2>
    </div>
    ${cardsHtml}`;
            }
          });

          // Add excepted findings section at end
          if (exceptedFindings.length > 0) {
            var exceptedCardsHtml = exceptedFindings.map(buildFindingCard).join('');
            findingsCategorySections += `
    <div class="finding-severity-header">
      <h2>ממצאים מוחרגים (${exceptedFindings.length})</h2>
    </div>
    ${exceptedCardsHtml}`;
          }
        } else {
          // Category-based sections (current behavior)
          catKeys.forEach(function(cat) {
            var catLabel = categoryMap[cat] || cat;
            var catFindings = findingsByCategory[cat];
            var cardsHtml = catFindings.map(buildFindingCard).join('');

            // Category heading in a plain div (no .page-section class) so it does
            // not trigger break-after:page by itself.  It flows onto the same page
            // as the first card's section.  The per-card sections carry the
            // break-after:page rule, producing one finding per page.
            findingsCategorySections += `
    <div class="finding-category-header">
      <h2>${escapeHtml(cat + ' – ' + catLabel)}</h2>
    </div>
    ${cardsHtml}`;
          });
        }

        const treatmentTableHtml = reportFindings.map(f => {
          const sev = state.severityMap[f.severity] || state.severityMap.medium;
          const anchorId = makeFindingAnchorId(f.id);

          // חישוב יעד סגירה לפי תאריך דו"ח + עדיפות הממצא
          let dueDate = calcDueDate(reportDate, f.priority);
          if (!dueDate) {
            // אם אין תאריך דו"ח או עדיפות לא ידועה – השאר placeholder
            dueDate = 'DD/MM/YYYY';
          }
          
          const linkOpen  = `<a href="#${anchorId}">`;
          const linkClose = `</a>`;

          return (
            '<tr>' +
              '<td>' + linkOpen + escapeHtml(f.id)   + linkClose + '</td>' +
              '<td>' + linkOpen + escapeHtml(f.title)+ linkClose + '</td>' +
              '<td>' + sevText(f.severity) + '</td>' +
              '<td>' + (escapeHtml(f.owner) || t.ownerPlaceholder) + '</td>' +
              '<td>' + dueDate + '</td>' +
              '<td>' + ((f.exception && f.exception.active) ? 'מוחרג' : t.statusOpen) + '</td>' +
            '</tr>'
          );
        }).join('\n');

        const appendixHtml = reportFindings.map(f => {
          // Join all policies; empty array produces '' (falsy) → falls back to '—'
          const allPolicies = f.policies.join(', ');
          return `
            <tr>
              <td>${escapeHtml(f.id)}</td>
              <td>${allPolicies ? escapeHtml(allPolicies) : '—'}</td>
              <td>${allPolicies ? escapeHtml(allPolicies) : '—'}</td>
              <td></td>
            </tr>`;
        }).join('\n');

        const execSummaryHtml = execSummary
          ? `<p>${escapeHtml(execSummary)}</p>`
          : `<p>${t.defaultExecSummary}</p>`;

        const keyTopicsHtml = linesToListHtml(keyTopics) ||
          `<p class="muted">${t.defaultKeyTopics}</p>`;

        const draftWatermarkStyle = isDraft ? `
<style>
.page-section {
  position: relative;
  isolation: isolate;
}
.page-section::before {
  content: "${lang === 'he' ? 'טיוטה' : 'DRAFT'}";
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%) rotate(-45deg);
  font-size: 120px;
  font-weight: 900;
  color: #888;
  opacity: 0.15;
  pointer-events: none;
  white-space: nowrap;
  z-index: -1;
}
</style>` : '';

        const html = `<!DOCTYPE html>
<html lang="${t.lang}" dir="${t.dir}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(teamName)}</title>

<style>
  * { box-sizing: border-box; }

  body {
    margin: 0;
    padding-top: 30mm;    /* למסך – גובה ההאדר (22mm) + מרווח */
    padding-bottom: 22mm; /* למסך – גובה הפוטר (15mm) + מרווח */
    font-family: Arial, "Segoe UI", Tahoma, sans-serif;
    background: #e5edf7;
    color: #222;
  }

  .print-header {
    position: fixed;      /* למסך – קבוע */
    top: 0;
    left: 0;
    right: 0;
    height: 22mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4mm 20mm;
    background: linear-gradient(to left, #0b3c5d, #15559b);
    color: #f9fafb;
    font-size: 11px;
    z-index: 1000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .print-footer {
    position: fixed;      /* למסך – קבוע */
    bottom: 0;
    left: 0;
    right: 0;
    height: 15mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 3mm 20mm;
    border-top: 1px solid #cbd5e1;
    background: #f8fafc;
    color: #64748b;
    font-size: 11px;
    z-index: 1000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .page-title-main {
    font-weight: bold;
    font-size: 14px;
    letter-spacing: 0.5px;
  }

  .page-logo {
    font-size: 11px;
    opacity: 0.9;
  }

  .report-content {
    margin-top: 0;
    margin-bottom: 0;
    padding: 0 15mm;
  }

  .page-section {
    page-break-after: always;
    background: #ffffff;
    margin: 0 auto 10mm auto;
    padding: 14mm 10mm 12mm 10mm;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.18);
    border-radius: 6px;
    border-top: 2px solid #0b3c5d;
  }

  .page-section:last-child {
    page-break-after: auto;
    margin-bottom: 0;
  }

  h1, h2, h3, h4 {
    margin-top: 8px;
    margin-bottom: 8px;
    color: #0b3c5d;
  }

  h1 {
    font-size: 26px;
    border-right: 4px solid #15559b;
    padding-right: 6px;
    margin-bottom: 10px;
    padding-top: 4px;
  }

  h2 {
    font-size: 19px;
    margin-top: 18px;
    border-right: 3px solid #1d4ed8;
    padding-right: 5px;
  }

  h3 {
    font-size: 15px;
    margin-top: 12px;
    color: #1e293b;
  }

  p {
    font-size: 13px;
    line-height: 1.6;
    margin: 4px 0;
    color: #111827;
  }

  ul, ol {
    font-size: 13px;
    line-height: 1.6;
    margin: 4px 0 4px 20px;
    color: #111827;
  }

  .muted {
    color: #6b7280;
    font-size: 12px;
  }

  /* Clickable URLs in finding text (linkify.js). Dark blue + underline: legible in grey print and still a
     real <a href> in the PDF. Long URLs wrap instead of clipping; isolate keeps the LTR URL intact in RTL. */
  a.finding-link {
    color: #1d4ed8;
    text-decoration: underline;
    overflow-wrap: anywhere;
    word-break: break-word;
    unicode-bidi: isolate;
  }

  .section-divider {
    border-top: 1px dashed #cbd5e1;
    margin: 15px 0;
  }

  .cover-page-inner {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    min-height: 220mm;
  }

  .cover-image {
    width: 100%;
    margin-bottom: 24px;
  }

  .cover-image img {
    display: block;
    margin: 0 auto;
  }

  .cover-main-title {
    font-size: 30px;
    font-weight: bold;
    margin-bottom: 10px;
    color: #0b3c5d;
  }

  .cover-subtitle {
    font-size: 16px;
    margin-bottom: 20px;
    color: #1f2937;
  }

  .cover-meta {
    margin-top: 25px;
    font-size: 14px;
    background: #eff6ff;
    border-radius: 6px;
    padding: 10px 12px;
    border: 1px solid #bfdbfe;
  }

  .cover-meta p {
    margin: 4px 0;
  }

  .cover-badge {
    margin-top: 40px;
    padding: 10px 15px;
    border-radius: 6px;
    font-size: 12px;
    background: #0b3c5d;
    color: #f9fafb;
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.35);
  }

  .toc-list {
    list-style: none;
    padding: 0;
    margin: 8px 0 0 0;
    font-size: 13px;
  }

  .toc-list a {
    color: #0b3c5d;
    text-decoration: none;
  }

  .toc-list a:hover {
    text-decoration: underline;
  }

  /* למסך – קפיצה מה-TOC עם מרווח מתחת להאדר */
  h1[id], h2[id], h3[id] {
    scroll-margin-top: 40mm;
  }

  .toc-item {
    display: flex;
    justify-content: space-between;
    border-bottom: 1px dotted #cbd5e1;
    padding: 4px 0;
  }

  .toc-item span {
    display: inline-block;
  }

  .toc-finding {
    padding-right: 20px;
    font-size: 12px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin: 10px 0;
    font-size: 12px;
  }

  th, td {
    padding: 6px 8px;
    vertical-align: top;
    border: 1px solid #d1d5db;
  }

  th {
    background: linear-gradient(to left, #0b3c5d, #15559b);
    color: #f9fafb;
    font-weight: bold;
  }

  tbody tr:nth-child(odd) {
    background: #f9fbff;
  }

  tbody tr:nth-child(even) {
    background: #ffffff;
  }

  .finding-wrap {
    margin-top: 8px;
  }

  .finding-wrap:first-child {
    margin-top: 0;
  }

  .finding-card {
    border-radius: 6px;
    padding: 10px 12px;
    margin-bottom: 10px;
    font-size: 12px;
    background: #f9fafb;
    border: 1px solid #e2e8f0;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
    overflow: hidden;
  }

  .finding-card-exception {
    border-color: #bbf7d0;
  }

  .exception-banner-pdf {
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: #f0fdf4;
    border: 1px solid #22c55e;
    border-right: 5px solid #16a34a;
    border-radius: 5px;
    padding: 8px 12px;
    margin-bottom: 10px;
    font-size: 12px;
    font-weight: 700;
    color: #15803d;
    letter-spacing: 0.2px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .exception-reason-pdf {
    font-size: 11px;
    font-weight: 400;
    color: #166534;
    line-height: 1.5;
    margin-top: 3px;
  }

  .finding-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 6px;
    border-bottom: 1px solid #e5e7eb;
    padding-bottom: 4px;
  }

  .finding-title {
    font-weight: bold;
    font-size: 13px;
    color: #0b3c5d;
  }

  .finding-id {
    font-size: 11px;
    color: #6b7280;
  }

  .severity-badge,
  .sev-badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    color: #fff;
    font-weight: bold;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.35);
    /* Prevent mid-word wrap when badge is a flex item under compression.
       white-space:nowrap: Hebrew text (e.g. "קריטי") must not split across lines.
       flex-shrink:0: badge must not be compressed when .finding-header flex row
       is tight due to a long title (reproduces on EAPM-006, 109-char title).
       Both properties apply to .toc-item .severity-badge and the Top 5 proposal
       too — write once here rather than duplicating in per-section rules. */
    white-space: nowrap;
    flex-shrink: 0;
  }

  .sev-critical { background: #b91c1c; }
  .sev-high     { background: #ef4444; }
  .sev-medium   { background: #f97316; }
  .sev-low      { background: #22c55e; }
  .sev-info     { background: #6b7280; }

  /* ── Top 5 — "3. חמשת הממצאים המשמעותיים ביותר" (#golden5) ─────────────────
     Markup: static/js/src/export.js → buildGolden5Html()
     RTL: logical properties only (inline-start = right, inline-end = left). */
  .golden5-chapter h1 { margin-bottom: 12px; }

  .golden5-card {
    padding-inline-start: 10px;
    padding-block-start: 0;
    padding-block-end: 9px;
    margin-block-end: 9px;
    border-inline-start: 3px solid #9ca3af;
    border-block-end: 1px solid #e5e7eb;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .golden5-card:last-child {
    margin-block-end: 0;
    padding-block-end: 0;
    border-block-end: 0;
  }
  .sev-border-critical { border-inline-start-color: #b91c1c; }
  .sev-border-high     { border-inline-start-color: #ef4444; }
  .sev-border-medium   { border-inline-start-color: #f97316; }
  .sev-border-low      { border-inline-start-color: #22c55e; }
  .sev-border-info     { border-inline-start-color: #6b7280; }

  .golden5-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-block-end: 3px;
    margin-block-end: 5px;
    border-block-end: 1px solid #e5e7eb;
  }
  .golden5-rank {
    direction: ltr;
    unicode-bidi: isolate;
    flex-shrink: 0;
    min-width: 26px;
    padding: 2px 7px;
    border-radius: 999px;
    background: #0b3c5d;
    color: #ffffff;
    font-size: 11px;
    font-weight: bold;
    line-height: 1.2;
    text-align: center;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .golden5-title {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    font-weight: bold;
    line-height: 1.3;
    color: #0b3c5d;
    unicode-bidi: plaintext;
    text-align: start;
    overflow-wrap: break-word;
  }
  .golden5-chapter .sev-badge {
    font-size: 10px;
    padding: 1px 7px;
    box-shadow: none;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .golden5-impact {
    font-size: 11.5px;
    line-height: 1.5;
    color: #374151;
    margin-block-start: 0;
    margin-block-end: 4px;
    unicode-bidi: plaintext;
    text-align: start;
    overflow-wrap: break-word;
  }
  .golden5-rec {
    font-size: 11.5px;
    line-height: 1.5;
    color: #1f2937;
    margin-block-start: 0;
    margin-block-end: 0;
    padding: 4px 8px;
    background: #f5f8fb;
    border-block-start: 1px solid #e5e7eb;
    border-block-end: 1px solid #e5e7eb;
    border-inline-end: 1px solid #e5e7eb;
    border-inline-start: 2px solid #0b3c5d;
    border-radius: 4px;
    text-align: start;
    overflow-wrap: break-word;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .golden5-rec::before {
    content: "המלצה: ";
    font-weight: bold;
    color: #0b3c5d;
  }

  .finding-section-title {
    font-weight: bold;
    margin-top: 6px;
    margin-bottom: 2px;
    color: #111827;
  }

  .tag-list {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 11px;
  }

  .tag-list li {
    display: inline-block;
    margin-left: 5px;
    margin-bottom: 3px;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid #cbd5e1;
    background: #eff6ff;
    color: #1e3a8a;
    word-break: break-word;
    max-width: 100%;
  }

  .two-column {
    display: flex;
    gap: 10px;
    margin-top: 4px;
  }

  .two-column > div {
    flex: 1;
    min-width: 0;
    background: #ffffff;
    border-radius: 4px;
    border: 1px solid #e5e7eb;
    padding: 6px;
    overflow: hidden;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }

  .detail-box {
    background: #ffffff;
    border: 1px solid #e5e7eb;
    border-radius: 4px;
    padding: 6px;
    margin-top: 4px;
    overflow: hidden;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }

  img {
    max-width: 100%;
    height: auto;
  }

  /* --------- PRINT – יציב ל-PDF --------- */
  @media print {
    body {
      background: #ffffff;
      margin: 0;
      padding: 0;       /* לא סומכים על padding של body בפרינט */
    }

    /* האדר: פעם אחת בראש המסמך, לא קבוע מעל שאר הדפים */
    .print-header {
      position: static !important;
      height: auto;
      padding: 4mm 20mm 2mm;
      z-index: 0;
    }

    /* הפוטר: קבוע בתחתית כל עמוד, מרחף מעל מרווח ה-@page התחתון */
    .print-footer {
      position: fixed !important;
      bottom: 0;
      left: 0;
      right: 0;
      height: 15mm;
      padding: 3mm 20mm;
      border-top: 1px solid #cbd5e1;
      background: #f8fafc;
      z-index: 10;
    }

    .report-content {
      margin-top: 0;
      margin-bottom: 0;
      padding: 0 15mm 0 15mm;
    }

    .page-section {
      box-shadow: none;
      margin: 0 auto 10mm auto;
      border-radius: 0;
      page-break-after: always;
    }

    .page-section:last-child {
      page-break-after: auto;
    }

    h1, h2, h3, h4 {
      margin-top: 8px;  /* בפרינט אין header fixed מעליהם */
    }

    .finding-wrap {
      break-inside: auto;
      page-break-inside: auto;
      margin-top: 10px;
    }

    .finding-wrap:first-child {
      padding-top: 0;
    }

    .finding-card {
      page-break-inside: auto;
      break-inside: auto;
      margin: 0 0 10px 0;
      overflow: visible;
    }

    .finding-header {
      break-inside: avoid;
      page-break-inside: avoid;
      break-after: avoid;
      page-break-after: avoid;
    }

    .finding-section-title {
      break-after: avoid;
      page-break-after: avoid;
    }

    .finding-severity-header {
      break-after: avoid;
      page-break-after: avoid;
    }

    .finding-card li {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    /* A long Reference line (report-technical.js marks it class="long-ref"; a Wiz filter URL with 40 resource ids wraps
       over ~48 lines, taller than a page) may break across pages. With break-inside:avoid Chromium pushed the whole
       line to a fresh page and left the page before it mostly blank. !important and the extra selector parts are
       needed: the PDF service injects ".finding-card li { break-inside: avoid !important }" after this stylesheet. */
    .finding-card .detail-box ul li.long-ref {
      break-inside: auto !important;
      page-break-inside: auto !important;
    }
  }
</style>
${draftWatermarkStyle}
</head>
<body>

  <div class="print-header">
    <div class="page-title-main">${escapeHtml(teamName)}</div>
    ${orgName ? '<div class="page-logo">' + escapeHtml(orgName) + '</div>' : ''}
  </div>

  <div class="print-footer">
    ${footerText ? '<div>' + escapeHtml(footerText) + '</div>' : '<div></div>'}
    <div>${t.reportDateFooter}: ${escapeHtml(reportDate || 'DD/MM/YYYY')}</div>
  </div>

  <main class="report-content">

    <section class="page-section cover">
      <div class="cover-page-inner">
        <div class="cover-main-title">${escapeHtml(teamName)}</div>
        <div class="cover-subtitle">${t.coverSubtitle}</div>
        ${coverImageDataUrl ? '<div class="cover-image"><img src="' + coverImageDataUrl + '" alt="CSPM Report Cover" style="width:100%;max-height:280px;object-fit:contain;border-radius:8px;"></div>' : ''}

        <div class="cover-meta">
          <p><strong>${t.clientLabel}:</strong> ${escapeHtml(client || '__________')}</p>
          ${subscriptionIds ? `<p><strong>Subscription IDs:</strong> ${escapeHtml(subscriptionIds).replace(/\n/g, ', ')}</p>` : ''}
          <p><strong>${t.cloudLabel}:</strong> ${escapeHtml(cloud || '__________')}</p>
          ${env ? `<p><strong>${t.envLabel}:</strong> ${escapeHtml(env)}</p>` : ''}
          <p><strong>${t.rangeLabel}:</strong> ${escapeHtml(range || '__________')}</p>
          <p><strong>${t.consultantLabel}:</strong> ${escapeHtml(consultant || '__________')}</p>
          <p><strong>${t.dateLabel}:</strong> ${escapeHtml(reportDate || '__________')}</p>
          ${reportVersion ? `<p><strong>${t.versionLabel}:</strong> ${escapeHtml(reportVersion)}</p>` : ''}
        </div>

        <div class="cover-badge">
          ${escapeHtml(coverNote)}
        </div>
      </div>
    </section>

    <section class="page-section">
      <h1>${t.toc}</h1>

        <ul class="toc-list">
        <li class="toc-item">
            <span><a href="#exec-summary">${t.execSummary}</a></span>
        </li>
        <li class="toc-item">
            <span><a href="#scope-method">${t.scopeMethod}</a></span>
        </li>
        <li class="toc-item">
            <span><a href="#findings-summary">${t.findingsSummary}</a></span>
        </li>
        <li class="toc-item">
            <span><a href="#detailed-findings">${t.detailedFindings}</a></span>
        </li>
        ${(function() {
          // Build TOC findings list in the same order as the body
          var tocFindings = [];
          if (severitySort) {
            // Severity-sort mode: critical → high → medium → low → info → excepted
            ['critical', 'high', 'medium', 'low', 'info'].forEach(function(sev) {
              if (findingsBySeverity[sev]) {
                tocFindings = tocFindings.concat(findingsBySeverity[sev]);
              }
            });
            tocFindings = tocFindings.concat(exceptedFindings);
          } else {
            // Category mode: use reportFindings as-is
            tocFindings = reportFindings;
          }
          return tocFindings.map(function(f) {
            var sev = state.severityMap[f.severity] || state.severityMap.medium;
            return '<li class="toc-item toc-finding"><span><a href="#' + makeFindingAnchorId(f.id) + '">' + escapeHtml(f.id) + ' – ' + escapeHtml(f.title) + '</a></span><span class="severity-badge ' + sev.class + '" style="font-size:9px;padding:1px 6px;">' + sevText(f.severity) + '</span></li>';
          }).join('\n');
        })()}
        <li class="toc-item">
            <span><a href="#recommendations">${t.recommendations}</a></span>
        </li>
        <li class="toc-item">
            <span><a href="#appendix-a">${t.appendix}</a></span>
        </li>
        </ul>

    </section>

    <section class="page-section">
      <h1 id="exec-summary">${t.execSummary}</h1>
      ${execSummaryHtml}
      <p><strong>${t.riskLabel}:</strong> ${escapeHtml(riskScore.label || (t[riskScore.level] || '—'))} (מחושב אוטומטית).</p>
      <!-- BUG NOTE: calcRiskScore() weights (critical:10, high:7, medium:4, low:1) differ
           from the domain model in CONTEXT.md (critical:4, high:3, medium:2, low:1).
           The reportRisk free-text field is preserved in state but not rendered here to
           avoid contradicting the computed label. Track as a separate weight-fix task. -->
      ${reportFindings.length ? '<p><strong>' + t.riskScoreLabel + ':</strong> ' + riskScore.percent + '% (' + (t[riskScore.level] || riskScore.label) + ') ' + t.riskScoreSuffix + '</p>' : ''}
    </section>

    <section class="section-intro" style="margin-top: 2rem;">
      <h2 id="scope-method">${t.scopeMethod}</h2>
      <h3>${t.scopeTitle}</h3>
      <p>${t.scopeText}</p>

      <h3>${t.toolsTitle}</h3>
      <p>${t.toolsText}</p>

      <h3>${t.methodTitle}</h3>
      <ul>
        ${t.methodItems.map(function(item) { return '<li>' + item + '</li>'; }).join('\n        ')}
      </ul>
    </section>

    <section class="section-intro">
      <h1 id="findings-summary">${t.findingsSummary}</h1>
      <p>${t.findingsSummaryText}</p>

      ${buildSeverityChartSvg({ critical: critCount, high: highCount, medium: medCount, low: lowCount, info: infoCount }, { critical: t.critical, high: t.high, medium: t.medium, low: t.low, info: t.info })}

      <table class="report-table">
        <thead>
          <tr>
            <th>${t.sevHeader}</th>
            <th>${t.countHeader}</th>
            <th>${t.notesHeader}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${t.critical}</td>
            <td>${critCount}${critExc ? ' <span style="font-size:10px;color:#888;">(כולל ' + critExc + ' מוחרגים)</span>' : ''}</td>
            <td>${t.critNote}</td>
          </tr>
          <tr>
            <td>${t.high}</td>
            <td>${highCount}${highExc ? ' <span style="font-size:10px;color:#888;">(כולל ' + highExc + ' מוחרגים)</span>' : ''}</td>
            <td>${t.highNote}</td>
          </tr>
          <tr>
            <td>${t.medium}</td>
            <td>${medCount}${medExc ? ' <span style="font-size:10px;color:#888;">(כולל ' + medExc + ' מוחרגים)</span>' : ''}</td>
            <td>${t.medNote}</td>
          </tr>
          <tr>
            <td>${t.low}</td>
            <td>${lowCount}${lowExc ? ' <span style="font-size:10px;color:#888;">(כולל ' + lowExc + ' מוחרגים)</span>' : ''}</td>
            <td>${t.lowNote}</td>
          </tr>
          <tr>
            <td>${t.info}</td>
            <td>${infoCount}</td>
            <td>${t.infoNote}</td>
          </tr>
        </tbody>
      </table>

      <h2>${t.keyTopics}</h2>
      ${keyTopicsHtml}

      ${catKeys.length > 1 ? '<h2>' + t.catBreakdown + '</h2>' + catMatrixHtml : ''}
    </section>

    <section class="section-intro findings-intro">
      <h1 id="detailed-findings">${t.detailedFindings}</h1>
      <p>
        ${t.detailedFindingsText}
      </p>
      ${!findingsCategorySections ? '<p class="muted">' + t.noFindings + '</p>' : ''}
    </section>
    ${findingsCategorySections}

    <section class="section-intro">
      <h1 id="recommendations">${t.recommendations}</h1>
      <p>${t.recsText}</p>

      <table class="report-table">
        <thead>
          <tr>
            <th>${t.colId}</th>
            <th>${t.colDesc}</th>
            <th>${t.colSev}</th>
            <th>${t.colOwner}</th>
            <th>${t.colDue}</th>
            <th>${t.colStatus}</th>
          </tr>
        </thead>
        <tbody>
          ${treatmentTableHtml || '<tr><td colspan="6">' + t.noFindings + '</td></tr>'}
        </tbody>
      </table>
    </section>

    <section class="section-intro">
      <h1 id="appendix-a">${t.appendix}</h1>
      <p>${t.appendixText}</p>

      <table class="report-table">
        <thead>
          <tr>
            <th>${t.colId}</th>
            <th>${t.colPolicy}</th>
            <th>${t.colFramework}</th>
            <th>${t.colNotes}</th>
          </tr>
        </thead>
        <tbody>
          ${appendixHtml || '<tr><td colspan="4">' + t.noFindings + '</td></tr>'}
        </tbody>
      </table>
    </section>

  </main>

  <div id="lightbox-overlay" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,0.85); z-index:9999; justify-content:center; align-items:center; cursor:pointer;" onclick="this.style.display='none';">
    <img id="lightbox-img" src="" alt="תמונה מוגדלת" style="max-width:95vw; max-height:95vh; border-radius:6px; box-shadow:0 0 30px rgba(0,0,0,0.5);">
  </div>

</body>
</html>`;

        return html;
      }

      genBtn.addEventListener('click', function() {
        if (!state.findings.length) {
          alert(t('אין ממצאים לייצוא.'));
          return;
        }
        const severitySortChk = document.getElementById('chk-severity-sort');
        const severitySort = severitySortChk && severitySortChk.checked;
        const html = buildReportHtml({ isDraft: state.loadedVersionStatus === 'draft', severitySort });
        const win = window.open('', '_blank');
        if (!win) {
          alert(t('הדפדפן חסם פתיחת חלון. צריך לאפשר Popups לדף הזה.'));
          return;
        }
        win.document.open();
        win.document.write(html);
        win.document.close();
        statusMsg.textContent = t('נוצר דו"ח בחלון חדש. אפשר להדפיס ל-PDF.');
      });

      dlBtn.addEventListener('click', function() {
        if (!state.findings.length) {
          alert(t('אין ממצאים לייצוא.'));
          return;
        }
        const severitySortChk = document.getElementById('chk-severity-sort');
        const severitySort = severitySortChk && severitySortChk.checked;
        const html = buildReportHtml({ isDraft: state.loadedVersionStatus === 'draft', severitySort });
        const blob = new Blob([html], { type: 'text/html' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = buildFilename('html');
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        statusMsg.textContent = t('קובץ HTML של הדו"ח ירד למחשב – אפשר לפתוח/לערוך אותו כרצונך.');
        try { localStorage.setItem('cspm_has_exported', '1'); } catch(e) {}
        updateStepper();
      });
      
      // ייצוא Snapshot כקובץ JSON
      exportJsonBtn.addEventListener('click', function() {
        const snapshot = buildSnapshot();
        const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
          type: 'application/json'
        });
        const url = URL.createObjectURL(blob);
        const a   = document.createElement('a');
        a.href = url;
        a.download = buildFilename('json');
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        statusMsg.textContent = t('תצורת הדו"ח יוצאה כקובץ JSON (meta + ממצאים).');
      });

      // ── AI Exception Reason Improver — Add Finding form ──────────────────────
      export function attachExceptionReasonButton_AddForm() {
        var excReasonWrap = document.getElementById('f-exception-reason-wrap');
        if (!excReasonWrap) return;
        // Double-attachment guard
        if (excReasonWrap.querySelector('.ai-improve-exception-add-row')) return;

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-ai btn-sm';
        btn.textContent = t('✨ שפר ניסוח');
        btn.setAttribute('data-i18n', '✨ שפר ניסוח'); // a language switch re-translates from this key
        btn.style.marginTop = '6px';

        var row = document.createElement('div');
        row.className = 'ai-improve-exception-add-row';
        row.appendChild(btn);

        var statusSpan = document.createElement('span');
        statusSpan.className = 'ai-status-msg';
        statusSpan.style.cssText = 'font-size:0.85em; margin-right:8px; color:#c0392b;';
        row.appendChild(statusSpan);

        excReasonWrap.appendChild(row);

        btn.addEventListener('click', function() {
          var textarea = document.getElementById('f-exception-reason');
          if (!textarea) return;
          var text = textarea.value.trim();
          statusSpan.textContent = '';
          if (!text) { statusSpan.textContent = t('אין טקסט לשיפור.'); return; }
          var modelSelect = document.getElementById('ai-model');
          var model = (modelSelect && modelSelect.value) || '';

          btn.disabled = true;
          btn.textContent = t('⏳ משפר...');

          fetch('/api/suggest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: text, field: 'exception_reason', model: model })
          })
          .then(function(r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
          })
          .then(function(data) {
            if (data.error) throw new Error(data.error);
            textarea.value = data.suggestion || '';
            textarea.dispatchEvent(new Event('input'));
          })
          .catch(function(err) {
            showToast(tFormat('שגיאה בשיפור הניסוח: {e}', { e: err.message }), 'error');
          })
          .finally(function() {
            btn.disabled = false;
            btn.textContent = t('✨ שפר ניסוח');
          });
        });
      }

      // ── AI Exception Reason Improver — Detail Pane dialog ────────────────────
      export function attachExceptionReasonButton_DetailPane() {
        var detailExceptionDialog = document.getElementById('detail-exception-dialog');
        if (!detailExceptionDialog) return;
        // Double-attachment guard
        if (detailExceptionDialog.querySelector('.ai-improve-exception-detail-row')) return;

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-ai btn-sm';
        btn.textContent = t('✨ שפר ניסוח');
        btn.setAttribute('data-i18n', '✨ שפר ניסוח'); // a language switch re-translates from this key
        btn.style.marginTop = '6px';

        var row = document.createElement('div');
        row.className = 'ai-improve-exception-detail-row';
        row.appendChild(btn);

        var statusSpan = document.createElement('span');
        statusSpan.className = 'ai-status-msg';
        statusSpan.style.cssText = 'font-size:0.85em; margin-right:8px; color:#c0392b;';
        row.appendChild(statusSpan);

        // Insert immediately after the textarea, before the Cancel/Confirm button bar
        var textarea = document.getElementById('detail-exception-reason-input');
        if (textarea) {
          textarea.insertAdjacentElement('afterend', row);
        } else {
          detailExceptionDialog.appendChild(row);
        }

        btn.addEventListener('click', function() {
          var ta = document.getElementById('detail-exception-reason-input');
          if (!ta) return;
          var text = ta.value.trim();
          statusSpan.textContent = '';
          if (!text) { statusSpan.textContent = t('אין טקסט לשיפור.'); return; }
          var modelSelect = document.getElementById('ai-model');
          var model = (modelSelect && modelSelect.value) || '';

          btn.disabled = true;
          btn.textContent = t('⏳ משפר...');

          fetch('/api/suggest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: text, field: 'exception_reason', model: model })
          })
          .then(function(r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
          })
          .then(function(data) {
            if (data.error) throw new Error(data.error);
            ta.value = data.suggestion || '';
            ta.dispatchEvent(new Event('input'));
          })
          .catch(function(err) {
            showToast(tFormat('שגיאה בשיפור הניסוח: {e}', { e: err.message }), 'error');
          })
          .finally(function() {
            btn.disabled = false;
            btn.textContent = t('✨ שפר ניסוח');
          });
        });
      }

      // ── BL-12: Temp Action Handler ──
      document.addEventListener('tempActionSelected', function(evt) {
        var detail = evt.detail || {};
        var findingIndex = detail.findingIndex;
        var action = detail.action; // 'temp_excepted'

        if (findingIndex === null || findingIndex === undefined) return;
        var finding = state.findings[findingIndex];
        if (!finding) return;
        if (blockTempActionIfAcknowledged(finding)) return;

        // BL-31: browser import and pipeline scans both stamp _sourceSubscription(s); merged findings list several
        var subscriptions = memorySubscriptionsForSave(finding);
        if (!subscriptions.length && finding.subscription) subscriptions = [finding.subscription];
        var subscription = subscriptions[0] || '';
        var title = finding.title || '';
        var product = ProductsPanel && ProductsPanel.selectedProduct;

        function applyLocally(note) {
          if (action !== 'temp_excepted') return;
          finding.exception = { active: true, reason: '', source: 'temp_excepted' };
          delete finding._wasTempActioned;
          delete finding._tempActionReason;
          delete finding._matchedLoosely; // BL-24
          showToast(t('הממצא הוחרג זמנית') + note, 'success');
          renderFindingsTable();
          showFindingDetail(findingIndex);
          autoSave();
        }

        // Without a selected product / source subscription there is no Product Memory to carry the
        // "return next cycle" reminder — apply the action to this report and say so.
        if (!product || !product.id) {
          applyLocally(' ' + t('(לא נשמר בזיכרון המוצר — לא נבחר מוצר)'));
          return;
        }
        if (!subscription || !title) {
          applyLocally(' ' + t('(לא נשמר בזיכרון המוצר — לממצא אין מנוי מקור)'));
          return;
        }

        // BL-31: one entry per subscription. The POST upserts, so snapshot any pre-existing entries first;
        // allSettled so a partial failure is rolled back (restore what existed, delete what did not)
        // instead of leaving a half-saved merged finding or destroying a permanent entry.
        var wrote = [];
        var pid = product.id;
        snapshotMemoryEntries(pid, subscriptions, title).then(function(snapshot) {
          return Promise.allSettled(subscriptions.map(function(sub) {
            return fetch('/api/products/' + encodeURIComponent(pid) + '/memory/entry', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ subscription: sub, title: title, reason: '', source: action, rule_key: finding._ruleKey || undefined })
            }).then(function(r) {
              if (!r.ok) throw new Error('HTTP ' + r.status);
              return r.json();
            }).then(function(data) {
              if (data.error) throw new Error(data.error);
              wrote.push(sub);
            });
          })).then(function(results) {
            var failed = results.filter(function(r) { return r.status === 'rejected'; })[0];
            if (!failed) { applyLocally(''); return; }
            // The finding is NOT marked locally; undo what this call wrote.
            return rollbackMemoryWrites(pid, title, wrote, snapshot).then(function() {
              throw (failed.reason || new Error('error'));
            });
          });
        })
        .catch(function(err) {
          showToast(tFormat('שגיאה בפעולה זמנית: {e}', { e: err.message }), 'error');
        });
      });


// ── Language switch mid-session: re-render JS-built views (they use t(), not data-i18n) ──
// Covers the findings table (row badges, list count, tab label), the detail pane (acknowledged banner,
// badges, actions menu, active tab) and the batch count. Checkbox selection and an open reason dialog
// are preserved across the re-render.
document.addEventListener(LANG_CHANGE_EVENT, function() {
  var checked = [];
  document.querySelectorAll('.finding-row-check:checked').forEach(function(cb) { checked.push(cb.getAttribute('data-idx')); });
  var dlg = document.getElementById('detail-exception-dialog');
  var dlgOpen = !!(dlg && dlg.style.display !== 'none');
  // Focus inside the reason dialog must survive the re-render; anywhere else it is left alone.
  var focusInDlg = !!(dlgOpen && dlg.contains(document.activeElement));
  renderFindingsTable();
  renderDashboard(); // recent-findings table uses t() for severity chips and headers
  // Header title (JS-set per tab, so setLang's data-i18n pass cannot know the right key)
  var activeTab = document.querySelector('.sidebar-item[aria-selected="true"]');
  var titleEl = document.getElementById('content-title');
  if (activeTab && titleEl && contentTitleFor(activeTab.id)) titleEl.textContent = contentTitleFor(activeTab.id);
  // Add / update button and edit-mode caption while a finding is being edited
  if (state.editingIndex !== null && state.editingIndex >= 0) {
    addBtn.textContent = t('עדכן ממצא');
    editState.textContent = tFormat('מצב: עריכת ממצא #{n}', { n: state.editingIndex + 1 });
  }
  if (state.selectedFindingIndex !== null && state.findings[state.selectedFindingIndex]) {
    showFindingDetail(state.selectedFindingIndex); // closes the reason dialog; reopened below
  }
  if (dlgOpen && dlg && state.selectedFindingIndex !== null) {
    dlg.style.display = '';
    var reasonInp = document.getElementById('detail-exception-reason-input');
    if (focusInDlg && reasonInp) reasonInp.focus();
  }
  if (checked.length) {
    checked.forEach(function(i) {
      var cb = document.querySelector('.finding-row-check[data-idx="' + i + '"]');
      if (cb) cb.checked = true;
    });
    updateBatchActions();
  }
});
