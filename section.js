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
    return Promise.resolve(storedParentInfo);
  }

  var desc = card.desc || '';
  var match = desc.match(/Child card of:\s*\*\*(.+?)\*\*\s*\((https:\/\/trello\.com\/c\/([a-zA-Z0-9]+)[^)]*)\)/);
  if (match) {
    var recovered = {
      id: match[3],
      name: match[1],
      url: match[2],
      status: 'active'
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

// Has this card ever been moved between lists or boards?
function hasMoved(cardId, creds) {
  return trelloApi('GET', '/cards/' + cardId + '/actions?filter=updateCard:idList,moveCardToBoard&limit=1', creds)
    .then(function (actions) { return actions.length > 0; });
}

// Check each child in Trello. Returned = archived, marked complete, or moved away and then back to the parent's list.
function syncChildren(children, creds, parentListId) {
  if (!children.length || !creds.key || !creds.token) return Promise.resolve(children);
  var changed = false;
  return Promise.all(children.map(function (child) {
    return trelloApi('GET', '/cards/' + child.id + '?fields=closed,dueComplete,name,url&board=true&board_fields=name&list=true', creds)
      .then(function (live) {
        var inParentList = !live.closed && !live.dueComplete && live.list && live.list.id === parentListId;
        return (inParentList ? hasMoved(child.id, creds) : Promise.resolve(false)).then(function (movedBack) {
        var status = live.closed || live.dueComplete || movedBack ? 'completed' : 'active';
        var location = live.closed ? 'Completed inside parent'
          : live.dueComplete ? 'Marked complete'
          : movedBack ? "Back in parent's list"
          : ((live.board && live.board.name) || 'Board') + ' > ' + ((live.list && live.list.name) || 'List');
        if (child.status !== status || child.location !== location || child.name !== live.name) {
          changed = true;
          child.status = status;
          child.location = location;
          child.name = live.name;
        }
        return child;
        });
      })
      .catch(function () { return child; });
  })).then(function (updated) {
    if (changed) t.set('card', 'shared', 'children', updated).catch(function () {});
    return updated;
  });
}

function render() {
  Promise.all([
    getCreds(),
    t.card('id', 'name', 'url', 'idList', 'desc'),
    t.get('card', 'shared', 'parentInfo'),
    t.get('card', 'shared', 'children')
  ]).then(function (results) {
    var creds = results[0];
    var card = results[1];
    var storedParentInfo = results[2];
    var children = results[3] || [];

    return Promise.all([
      resolveParentInfo(card, storedParentInfo, creds),
      syncChildren(children, creds, card.idList)
    ]).then(function (resolved) {
      var parentInfo = resolved[0];
      children = resolved[1];
      var warnEl = document.getElementById('auth-warning');
      if (warnEl) {
        warnEl.style.display = (!creds.key || !creds.token) ? 'block' : 'none';
      }

      var bannerEl = document.getElementById('child-banner');
      if (bannerEl) {
        if (parentInfo && parentInfo.id) {
          bannerEl.style.display = 'flex';
          var isCompleted = parentInfo.status === 'completed';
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
            moveBtn.onclick = function (ev) {
              t.popup({
                title: 'Move Child Card',
                url: './move.html',
                mouseEvent: ev,
                height: 240
              });
            };

            var attachBtn = document.createElement('button');
            attachBtn.type = 'button';
            attachBtn.textContent = 'Upload Attachment';
            attachBtn.onclick = function (ev) {
              t.popup({
                title: 'Upload Attachment',
                url: './attach.html',
                mouseEvent: ev,
                height: 200
              });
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

          if (!isDone) {
            var btnGroup = document.createElement('div');
            btnGroup.className = 'btn-row';

            var openBtn = document.createElement('a');
            openBtn.href = child.url;
            openBtn.target = '_blank';
            openBtn.innerHTML = '<button type="button">Open</button>';
            btnGroup.appendChild(openBtn);

            li.appendChild(btnGroup);
          }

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

// Updates the parent straight away when it is on the same board
function markReturned(t, parentId, childId) {
  return t.get(parentId, 'shared', 'children').then(function (list) {
    if (!Array.isArray(list)) return;
    list.forEach(function (c) {
      if (c.id === childId) {
        c.status = 'completed';
        c.location = 'Completed inside parent';
      }
    });
    return t.set(parentId, 'shared', 'children', list);
  }).catch(function () {});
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
      return trelloApi('PUT', '/cards/' + childCard.id, creds, { closed: true });
    })
    .then(function () {
      parentInfo.status = 'completed';
      return t.set('card', 'shared', 'parentInfo', parentInfo);
    })
    .then(function () {
      return markReturned(t, parentInfo.id, childCard.id);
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
  render();
});

t.render(render);
