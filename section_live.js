var t = TrelloPowerUp.iframe();

function resize() {
  try {
    t.sizeTo('#app').done();
  } catch (e) {}
}

function setStatus(msg, isError) {
  var el = document.getElementById('status-msg');
  if (!el) return;
  el.textContent = msg || '';
  el.style.color = isError ? '#c9372c' : '#1f845a';
  resize();
}

function getCreds() {
  return Promise.all([
    t.get('member', 'private', 'trelloApiKey'),
    t.get('board', 'shared', 'trelloApiKey'),
    t.get('member', 'private', 'trelloToken')
  ]).then(function (res) {
    var key = res[0] || res[1];
    if (key && !res[0]) {
      t.set('member', 'private', 'trelloApiKey', key).catch(function () {});
    }
    if (key && !res[1]) {
      t.set('board', 'shared', 'trelloApiKey', key).catch(function () {});
    }
    return { key: key, token: res[2] };
  });
}

function trelloApi(method, path, creds, bodyObj) {
  var sep = path.indexOf('?') === -1 ? '?' : '&';
  var url = 'https://api.trello.com/1' + path + sep + 'key=' + encodeURIComponent(creds.key) + '&token=' + encodeURIComponent(creds.token);
  var opts = {
    method: method,
    headers: { 'Content-Type': 'application/json' }
  };
  if (bodyObj) {
    opts.body = JSON.stringify(bodyObj);
  }
  return fetch(url, opts).then(function (resp) {
    if (!resp.ok) {
      return resp.text().then(function (txt) {
        throw new Error('Trello API (' + resp.status + '): ' + txt);
      });
    }
    return resp.json();
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, function (m) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
  });
}

function resolveParentInfo(card, storedParentInfo, creds) {
  if (storedParentInfo && storedParentInfo.id) {
    if (card.closed && storedParentInfo.status !== 'completed') {
      storedParentInfo.status = 'completed';
      t.set('card', 'shared', 'parentInfo', storedParentInfo).catch(function () {});
    }
    return Promise.resolve(storedParentInfo);
  }

  var desc = card.desc || '';
  var match = desc.match(/Child card of:\s*\*\*(.+?)\*\*\s*\((https:\/\/trello\.com\/c\/([a-zA-Z0-9]+)[^)]*)\)/);
  if (match) {
    var recovered = {
      id: match[3],
      name: match[1],
      url: match[2],
      status: card.closed ? 'completed' : 'active'
    };
    if (creds && creds.key && creds.token) {
      return trelloApi('GET', '/cards/' + match[3] + '?fields=id,name,url,idList,idBoard', creds)
        .then(function (fullParent) {
          recovered.id = fullParent.id;
          recovered.name = fullParent.name;
          recovered.url = fullParent.url;
          recovered.idList = fullParent.idList;
          recovered.idBoard = fullParent.idBoard;
          return t.set('card', 'shared', 'parentInfo', recovered).then(function () {
            return recovered;
          });
        })
        .catch(function () {
          return t.set('card', 'shared', 'parentInfo', recovered).then(function () {
            return recovered;
          });
        });
    }
    return t.set('card', 'shared', 'parentInfo', recovered).then(function () {
      return recovered;
    });
  }

  return Promise.resolve(null);
}

// Sync each child card's live status (closed => completed/returned) and board/list location
function syncChildrenLiveStatus(children, creds) {
  if (!Array.isArray(children) || children.length === 0 || !creds || !creds.key || !creds.token) {
    return Promise.resolve(children || []);
  }

  var changed = false;
  var tasks = children.map(function (child) {
    if (!child || !child.id) return Promise.resolve(child);

    return trelloApi('GET', '/cards/' + child.id + '?fields=closed,name,url&board=true&board_fields=name&list=true&list_fields=name', creds)
      .then(function (liveCard) {
        var isClosed = Boolean(liveCard.closed);
        var newStatus = isClosed ? 'completed' : 'active';
        var newLocation = isClosed
          ? 'Completed inside parent'
          : ((liveCard.board && liveCard.board.name ? liveCard.board.name : 'Board') + ' > ' + (liveCard.list && liveCard.list.name ? liveCard.list.name : 'List'));

        if (child.status !== newStatus || child.location !== newLocation || (liveCard.name && child.name !== liveCard.name)) {
          changed = true;
          child.status = newStatus;
          child.location = newLocation;
          if (liveCard.name) child.name = liveCard.name;
          if (liveCard.url) child.url = liveCard.url;
        }
        return child;
      })
      .catch(function () {
        return child;
      });
  });

  return Promise.all(tasks).then(function (updatedChildren) {
    if (changed) {
      t.set('card', 'shared', 'children', updatedChildren).catch(function () {});
    }
    return updatedChildren;
  });
}

// Inline Move Panel Logic
function loadListsForBoard(creds, boardId, preselectListId) {
  var listSelect = document.getElementById('move-list-select');
  listSelect.innerHTML = '<option value="">Loading lists...</option>';
  resize();
  return trelloApi('GET', '/boards/' + boardId + '/lists?filter=open', creds).then(function (lists) {
    listSelect.innerHTML = '';
    lists.forEach(function (l) {
      var opt = document.createElement('option');
      opt.value = l.id;
      opt.textContent = l.name;
      if (l.id === preselectListId) opt.selected = true;
      listSelect.appendChild(opt);
    });
    resize();
  });
}

function openMovePanel(creds, card) {
  document.getElementById('attach-panel').style.display = 'none';
  var panel = document.getElementById('move-panel');
  panel.style.display = 'block';
  setStatus('', false);

  if (!creds.key || !creds.token) {
    setStatus('Please authorize Trello first.', true);
    return;
  }

  var boardSelect = document.getElementById('move-board-select');
  boardSelect.innerHTML = '<option value="">Loading boards...</option>';
  resize();

  Promise.all([
    trelloApi('GET', '/members/me/boards?filter=open&fields=name,id', creds),
    t.board('id').catch(function () { return { id: '' }; })
  ]).then(function (res) {
    var boards = res[0] || [];
    var currentBoardId = res[1].id;
    boardSelect.innerHTML = '';
    boards.forEach(function (b) {
      var opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = b.name;
      if (b.id === currentBoardId) opt.selected = true;
      boardSelect.appendChild(opt);
    });
    return loadListsForBoard(creds, boardSelect.value, card.idList);
  }).catch(function (err) {
    setStatus('Could not load boards: ' + (err.message || err), true);
  });
}

function openAttachPanel(creds) {
  document.getElementById('move-panel').style.display = 'none';
  var panel = document.getElementById('attach-panel');
  panel.style.display = 'block';
  setStatus('', false);

  if (!creds.key || !creds.token) {
    setStatus('Please authorize Trello first.', true);
    return;
  }
  resize();
}

function render() {
  Promise.all([
    getCreds(),
    t.card('id', 'name', 'url', 'idList', 'desc', 'closed'),
    t.get('card', 'shared', 'parentInfo'),
    t.get('card', 'shared', 'children')
  ]).then(function (results) {
    var creds = results[0];
    var card = results[1];
    var storedParentInfo = results[2];
    var rawChildren = results[3] || [];

    return Promise.all([
      resolveParentInfo(card, storedParentInfo, creds),
      syncChildrenLiveStatus(rawChildren, creds)
    ]).then(function (resolved) {
      var parentInfo = resolved[0];
      var children = resolved[1];

      var warnEl = document.getElementById('auth-warning');
      if (warnEl) {
        warnEl.style.display = (!creds.key || !creds.token) ? 'block' : 'none';
      }

      var bannerEl = document.getElementById('child-banner');
      if (bannerEl) {
        if (parentInfo && parentInfo.id) {
          bannerEl.style.display = 'flex';
          var isCompleted = parentInfo.status === 'completed' || Boolean(card.closed);
          bannerEl.className = isCompleted ? 'banner completed' : 'banner';

          var linkHtml = 'Child of: <a href="' + parentInfo.url + '" target="_blank">' + escapeHtml(parentInfo.name) + '</a>';
          if (isCompleted) {
            linkHtml += ' <strong>(Completed &amp; Returned to Parent)</strong>';
          }
          document.getElementById('parent-link-text').innerHTML = linkHtml;

          var actionsEl = document.getElementById('child-actions');
          actionsEl.innerHTML = '';

          if (!isCompleted) {
            var moveBtn = document.createElement('button');
            moveBtn.type = 'button';
            moveBtn.textContent = 'Move to List/Board';
            moveBtn.onclick = function () {
              openMovePanel(creds, card);
            };

            var attachBtn = document.createElement('button');
            attachBtn.type = 'button';
            attachBtn.textContent = 'Upload Attachment';
            attachBtn.onclick = function () {
              openAttachPanel(creds);
            };

            var completeBtn = document.createElement('button');
            completeBtn.type = 'button';
            completeBtn.className = 'mod-primary';
            completeBtn.textContent = 'Completed';
            completeBtn.onclick = function () {
              completeChildCard(creds, card, parentInfo);
            };

            actionsEl.appendChild(moveBtn);
            actionsEl.appendChild(attachBtn);
            actionsEl.appendChild(completeBtn);
          }
        } else {
          bannerEl.style.display = 'none';
        }
      }

      var listEl = document.getElementById('children-list');
      if (listEl) {
        listEl.innerHTML = '';
        children.forEach(function (child) {
          var li = document.createElement('li');
          var isDone = child.status === 'completed';
          li.className = isDone ? 'child-item done' : 'child-item';

          var infoDiv = document.createElement('div');
          infoDiv.className = 'child-info';

          var titleLink = document.createElement('a');
          titleLink.className = 'child-title';
          titleLink.href = child.url;
          titleLink.target = '_blank';
          titleLink.textContent = child.name;

          var metaDiv = document.createElement('div');
          metaDiv.className = 'child-meta';
          var pill = isDone
            ? '<span class="pill pill-done">Returned</span>'
            : '<span class="pill pill-active">Active</span>';
          metaDiv.innerHTML = pill + escapeHtml(child.location || 'On board');

          infoDiv.appendChild(titleLink);
          infoDiv.appendChild(metaDiv);
          li.appendChild(infoDiv);

          var btnGroup = document.createElement('div');
          btnGroup.className = 'btn-row';

          var openBtn = document.createElement('a');
          openBtn.href = child.url;
          openBtn.target = '_blank';
          openBtn.innerHTML = '<button type="button">Open</button>';
          btnGroup.appendChild(openBtn);

          li.appendChild(btnGroup);
          listEl.appendChild(li);
        });
      }

      resize();
    });
  }).catch(function (err) {
    setStatus('Load error: ' + (err.message || err), true);
  });
}

function handleCreateChild(e) {
  if (e) e.preventDefault();
  var input = document.getElementById('new-child-name');
  var submitBtn = document.querySelector('#create-child-form button[type="submit"]');
  var childName = input ? input.value.trim() : '';
  if (!childName) return;

  setStatus('Creating child card...', false);
  if (input) input.disabled = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating...';
  }

  Promise.all([
    getCreds(),
    t.card('id', 'name', 'url', 'idList'),
    t.board('id', 'name').catch(function () { return { id: '', name: 'Board' }; }),
    t.list('name').catch(function () { return { name: 'Current List' }; }),
    t.get('card', 'shared', 'children').catch(function () { return []; })
  ]).then(function (res) {
    var creds = res[0];
    var parentCard = res[1];
    var board = res[2] || { id: '', name: 'Board' };
    var list = res[3] || { name: 'Current List' };
    var existingChildren = Array.isArray(res[4]) ? res[4] : [];

    if (!creds.key || !creds.token) {
      throw new Error('Missing API Key or Authorization Token. Click Setup / Authorize Hierarchy first.');
    }

    var desc = 'Child card of: **' + parentCard.name + '** (' + parentCard.url + ')';

    return trelloApi('POST', '/cards', creds, {
      name: childName,
      desc: desc,
      idList: parentCard.idList,
      pos: 'bottom'
    }).then(function (newCard) {
      var locationLabel = board.name + ' > ' + list.name;

      var attachParent = trelloApi('POST', '/cards/' + newCard.id + '/attachments', creds, {
        name: 'Parent Card: ' + parentCard.name,
        url: parentCard.url
      }).catch(function () {});

      var attachChild = trelloApi('POST', '/cards/' + parentCard.id + '/attachments', creds, {
        name: 'Child Card: ' + newCard.name,
        url: newCard.url
      }).catch(function () {});

      existingChildren.push({
        id: newCard.id,
        name: newCard.name,
        url: newCard.url,
        location: locationLabel,
        status: 'active'
      });

      return Promise.all([
        attachParent,
        attachChild,
        t.set('card', 'shared', 'children', existingChildren)
      ]);
    });
  }).then(function () {
    if (input) {
      input.value = '';
      input.disabled = false;
    }
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = '+ Add Child';
    }
    setStatus('Child card created!', false);
    render();
  }).catch(function (err) {
    if (input) input.disabled = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = '+ Add Child';
    }
    setStatus(err.message || String(err), true);
  });
}

function completeChildCard(creds, childCard, parentInfo) {
  if (!creds.key || !creds.token) {
    setStatus('Please authorize Trello first.', true);
    return;
  }

  setStatus('Returning child card to parent...', false);

  trelloApi('POST', '/cards/' + parentInfo.id + '/actions/comments', creds, {
    text: '✅ Child card completed and returned to parent: [' + childCard.name + '](' + childCard.url + ')'
  })
    .then(function () {
      parentInfo.status = 'completed';
      return t.set('card', 'shared', 'parentInfo', parentInfo);
    })
    .then(function () {
      return trelloApi('PUT', '/cards/' + childCard.id, creds, {
        closed: true
      });
    })
    .then(function () {
      setStatus('Completed & returned to parent!', false);
      render();
    })
    .catch(function (err) {
      setStatus(err.message || String(err), true);
    });
}

window.addEventListener('DOMContentLoaded', function () {
  var form = document.getElementById('create-child-form');
  if (form) {
    form.addEventListener('submit', handleCreateChild);
  }

  document.getElementById('close-move-btn').addEventListener('click', function () {
    document.getElementById('move-panel').style.display = 'none';
    resize();
  });

  document.getElementById('close-attach-btn').addEventListener('click', function () {
    document.getElementById('attach-panel').style.display = 'none';
    resize();
  });

  document.getElementById('move-board-select').addEventListener('change', function (e) {
    var boardId = e.target.value;
    if (!boardId) return;
    getCreds().then(function (creds) {
      return loadListsForBoard(creds, boardId);
    }).catch(function (err) {
      setStatus(err.message || String(err), true);
    });
  });

  document.getElementById('inline-move-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var boardSelect = document.getElementById('move-board-select');
    var listSelect = document.getElementById('move-list-select');
    var targetBoardId = boardSelect.value;
    var targetListId = listSelect.value;
    var btn = document.getElementById('confirm-move-btn');

    if (!targetBoardId || !targetListId) return;

    btn.disabled = true;
    btn.textContent = 'Moving...';
    setStatus('Moving card...', false);

    Promise.all([getCreds(), t.card('id')]).then(function (res) {
      var creds = res[0];
      var cardId = res[1].id;
      return trelloApi('PUT', '/cards/' + cardId, creds, {
        idBoard: targetBoardId,
        idList: targetListId,
        pos: 'top'
      });
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Move Card Now';
      document.getElementById('move-panel').style.display = 'none';
      setStatus('Card moved to ' + boardSelect.options[boardSelect.selectedIndex].text + ' > ' + listSelect.options[listSelect.selectedIndex].text + '!', false);
      resize();
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = 'Move Card Now';
      setStatus('Move failed: ' + (err.message || err), true);
    });
  });

  document.getElementById('inline-attach-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var fileInput = document.getElementById('inline-file-input');
    var customName = document.getElementById('inline-file-name').value.trim();
    var btn = document.getElementById('confirm-attach-btn');

    if (!fileInput.files || !fileInput.files[0]) return;
    var file = fileInput.files[0];

    btn.disabled = true;
    btn.textContent = 'Uploading...';
    setStatus('Uploading attachment...', false);

    Promise.all([getCreds(), t.card('id')]).then(function (res) {
      var creds = res[0];
      var cardId = res[1].id;

      var formData = new FormData();
      formData.append('key', creds.key);
      formData.append('token', creds.token);
      formData.append('file', file);
      if (customName) {
        formData.append('name', customName);
      }

      return fetch('https://api.trello.com/1/cards/' + cardId + '/attachments', {
        method: 'POST',
        body: formData
      }).then(function (resp) {
        if (!resp.ok) {
          return resp.text().then(function (txt) {
            throw new Error('Upload failed (' + resp.status + '): ' + txt);
          });
        }
        return resp.json();
      });
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Upload File';
      fileInput.value = '';
      document.getElementById('inline-file-name').value = '';
      document.getElementById('attach-panel').style.display = 'none';
      setStatus('File uploaded to card!', false);
      resize();
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = 'Upload File';
      setStatus(err.message || String(err), true);
    });
  });

  render();
});

t.render(render);
