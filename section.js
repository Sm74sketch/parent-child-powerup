var t = TrelloPowerUp.iframe();

function resize() {
  t.sizeTo('#app').done();
}

function setError(msg) {
  document.getElementById('status-msg').textContent = msg || '';
  resize();
}

function getCreds() {
  return Promise.all([
    t.get('board', 'shared', 'trelloApiKey'),
    t.get('member', 'private', 'trelloToken')
  ]).then(function (res) {
    return { key: res[0], token: res[1] };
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

function render() {
  setError('');
  Promise.all([
    getCreds(),
    t.card('id', 'name', 'url', 'idList', 'idBoard'),
    t.get('card', 'shared', 'parentInfo'),
    t.get('card', 'shared', 'children')
  ]).then(function (results) {
    var creds = results[0];
    var card = results[1];
    var parentInfo = results[2];
    var children = results[3] || [];

    var warnEl = document.getElementById('auth-warning');
    warnEl.style.display = (!creds.key || !creds.token) ? 'block' : 'none';

    var bannerEl = document.getElementById('child-banner');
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
        moveBtn.textContent = 'Move to List/Board';
        moveBtn.onclick = function () {
          t.popup({
            title: 'Move Child Card',
            url: './move.html',
            height: 240
          });
        };

        var attachBtn = document.createElement('button');
        attachBtn.textContent = 'Upload Attachment';
        attachBtn.onclick = function () {
          t.popup({
            title: 'Upload Attachment',
            url: './attach.html',
            height: 200
          });
        };

        var completeBtn = document.createElement('button');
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

    var listEl = document.getElementById('children-list');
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

    resize();
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, function (m) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
  });
}

document.getElementById('create-child-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var input = document.getElementById('new-child-name');
  var childName = input.value.trim();
  if (!childName) return;

  Promise.all([
    getCreds(),
    t.card('id', 'name', 'url', 'idList', 'idBoard'),
    t.board('name'),
    t.list('name'),
    t.get('card', 'shared', 'children')
  ]).then(function (res) {
    var creds = res[0];
    var parentCard = res[1];
    var board = res[2];
    var list = res[3];
    var existingChildren = res[4] || [];

    if (!creds.key || !creds.token) {
      setError('Please configure your API Key and Authorize Trello first.');
      return;
    }

    input.disabled = true;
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
      });

      var attachChild = trelloApi('POST', '/cards/' + parentCard.id + '/attachments', creds, {
        name: 'Child Card: ' + newCard.name,
        url: newCard.url
      });

      var setChildMeta = trelloApi('PUT', '/cards/' + newCard.id + '/pluginData', creds, {
        value: JSON.stringify({
          parentInfo: {
            id: parentCard.id,
            name: parentCard.name,
            url: parentCard.url,
            idList: parentCard.idList,
            idBoard: parentCard.idBoard,
            status: 'active'
          }
        })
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
        setChildMeta,
        t.set('card', 'shared', 'children', existingChildren)
      ]);
    }).then(function () {
      input.value = '';
      input.disabled = false;
      render();
    }).catch(function (err) {
      input.disabled = false;
      setError(err.message);
    });
  });
});

function completeChildCard(creds, childCard, parentInfo) {
  if (!creds.key || !creds.token) {
    setError('Please authorize Trello first.');
    return;
  }

  trelloApi('GET', '/cards/' + parentInfo.id + '/pluginData', creds)
    .then(function (pluginDataList) {
      var updates = [];
      (pluginDataList || []).forEach(function (entry) {
        try {
          var parsed = JSON.parse(entry.value);
          if (parsed && Array.isArray(parsed.children)) {
            parsed.children = parsed.children.map(function (c) {
              if (c.id === childCard.id) {
                c.status = 'completed';
                c.location = 'Completed inside parent';
              }
              return c;
            });
            updates.push(
              trelloApi('PUT', '/cards/' + parentInfo.id + '/pluginData', creds, {
                value: JSON.stringify(parsed)
              })
            );
          }
        } catch (e) {}
      });
      return Promise.all(updates);
    })
    .catch(function () {})
    .then(function () {
      return trelloApi('POST', '/cards/' + parentInfo.id + '/actions/comments', creds, {
        text: '✅ Child card completed and returned to parent: [' + childCard.name + '](' + childCard.url + ')'
      });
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
      render();
    })
    .catch(function (err) {
      setError(err.message);
    });
}

t.render(render);
