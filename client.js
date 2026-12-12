var BASE_URL = 'https://sm74sketch.github.io/parent-child-powerup';
var ICON_WHITE = BASE_URL + '/icon-hierarchy-white.svg';
var ICON_DARK = BASE_URL + '/icon-hierarchy-dark.svg';

function detectParentFromCard(card, storedParentInfo) {
  if (storedParentInfo && storedParentInfo.id) {
    return storedParentInfo;
  }
  var desc = (card && card.desc) || '';
  var match = desc.match(/Child card of:\s*\*\*(.+?)\*\*\s*\((https:\/\/trello\.com\/c\/([a-zA-Z0-9]+)[^)]*)\)/);
  if (match) {
    return {
      id: match[3],
      name: match[1],
      url: match[2],
      status: 'active'
    };
  }
  return null;
}

function resolveCreds(t) {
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

TrelloPowerUp.initialize({
  'authorization-status': function (t, options) {
    return resolveCreds(t).then(function (creds) {
      return { authorized: Boolean(creds.key && creds.token) };
    });
  },

  'show-authorization': function (t, options) {
    return t.popup({
      title: 'Authorize Parent & Child Power-Up',
      url: './auth.html',
      height: 195
    });
  },

  'show-settings': function (t, options) {
    return t.popup({
      title: 'Parent & Child Power-Up Settings',
      url: './settings.html',
      height: 250
    });
  },

  'board-buttons': function (t, options) {
    return [
      {
        icon: {
          dark: ICON_WHITE,
          light: ICON_DARK
        },
        text: 'Parent & Child',
        callback: function (t) {
          return t.modal({
            title: 'Parent & Child Hierarchy',
            url: './board-table.html',
            fullscreen: true
          });
        }
      }
    ];
  },

  'card-back-section': function (t, options) {
    return {
      title: 'Parent & Child Cards',
      icon: ICON_DARK,
      content: {
        type: 'iframe',
        url: t.signUrl('./section.html'),
        height: 160
      }
    };
  },

  'card-buttons': function (t, options) {
    return Promise.all([
      resolveCreds(t),
      t.get('card', 'shared', 'parentInfo'),
      t.card('id', 'name', 'url', 'desc')
    ]).then(function (res) {
      var creds = res[0];
      var parentInfo = detectParentFromCard(res[2], res[1]);
      var buttons = [];

      if (!creds.key || !creds.token) {
        buttons.push({
          icon: ICON_DARK,
          text: 'Setup / Authorize Hierarchy',
          callback: function (t) {
            return t.popup({
              title: 'Parent & Child Actions',
              items: [
                {
                  text: '1. Configure API Key',
                  callback: function (t) {
                    return t.popup({ title: 'API Key Settings', url: './settings.html', height: 250 });
                  }
                },
                {
                  text: '2. Authorize Trello Account',
                  callback: function (t) {
                    return t.popup({ title: 'Authorize Trello', url: './auth.html', height: 195 });
                  }
                }
              ]
            });
          }
        });
      }

      if (parentInfo && parentInfo.id && parentInfo.status !== 'completed') {
        buttons.push({
          icon: ICON_DARK,
          text: 'Move Child to List/Board',
          callback: function (t) {
            return t.popup({
              title: 'Move Child Card',
              url: './move.html',
              height: 240
            });
          }
        });

        buttons.push({
          icon: ICON_DARK,
          text: 'Upload Attachment',
          callback: function (t) {
            return t.popup({
              title: 'Upload Attachment',
              url: './attach.html',
              height: 200
            });
          }
        });

        buttons.push({
          icon: ICON_DARK,
          text: 'Complete & Return to Parent',
          callback: function (t) {
            var childCard = res[2];
            var commentUrl = 'https://api.trello.com/1/cards/' + parentInfo.id + '/actions/comments?key=' + encodeURIComponent(creds.key) + '&token=' + encodeURIComponent(creds.token);
            var archiveUrl = 'https://api.trello.com/1/cards/' + childCard.id + '?key=' + encodeURIComponent(creds.key) + '&token=' + encodeURIComponent(creds.token);

            var check = function (resp) {
              if (!resp.ok) throw new Error('Trello API ' + resp.status);
              return resp;
            };

            return fetch(commentUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: '✅ Child card completed and returned to parent: [' + childCard.name + '](' + childCard.url + ')'
              })
            }).then(check).then(function () {
              return fetch(archiveUrl, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ closed: true })
              });
            }).then(check).then(function () {
              parentInfo.status = 'completed';
              return t.set('card', 'shared', 'parentInfo', parentInfo);
            }).then(function () {
              return markReturned(t, parentInfo.id, childCard.id);
            }).catch(function (err) {
              return t.alert({ message: 'Could not complete card: ' + err.message, display: 'error' });
            });
          }
        });
      }

      return buttons;
    });
  },

  'card-badges': function (t, options) {
    return Promise.all([
      t.get('card', 'shared', 'parentInfo'),
      t.get('card', 'shared', 'children'),
      t.card('desc')
    ]).then(function (res) {
      var parentInfo = detectParentFromCard(res[2], res[0]);
      var children = res[1] || [];
      var badges = [];

      if (parentInfo && parentInfo.id) {
        badges.push({
          text: parentInfo.status === 'completed' ? 'Child (Returned)' : 'Child of: ' + parentInfo.name,
          color: parentInfo.status === 'completed' ? 'green' : 'sky'
        });
      }

      if (children.length > 0) {
        var doneCount = children.filter(function (c) { return c.status === 'completed'; }).length;
        badges.push({
          text: 'Children: ' + doneCount + '/' + children.length,
          color: doneCount === children.length ? 'green' : 'blue'
        });
      }

      return badges;
    });
  }
});
