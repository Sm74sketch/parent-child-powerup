var BASE_URL = 'https://sm74sketch.github.io/parent-child-powerup';
var ICON_WHITE = BASE_URL + '/icon-hierarchy-white.svg';
var ICON_DARK = BASE_URL + '/icon-hierarchy-dark.svg';
var TABLE_WHITE = BASE_URL + '/icon-table-white.svg';
var TABLE_DARK = BASE_URL + '/icon-table-dark.svg';

TrelloPowerUp.initialize({
  'authorization-status': function (t, options) {
    return Promise.all([
      t.get('board', 'shared', 'trelloApiKey'),
      t.get('member', 'private', 'trelloToken')
    ]).then(function (res) {
      return { authorized: Boolean(res[0] && res[1]) };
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
          dark: TABLE_WHITE,
          light: TABLE_DARK
        },
        text: 'Jobs table',
        callback: function (t) {
          return t.modal({
            title: 'Jobs Table — Parent & Child Hierarchy',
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
      t.get('board', 'shared', 'trelloApiKey'),
      t.get('member', 'private', 'trelloToken'),
      t.get('card', 'shared', 'parentInfo')
    ]).then(function (res) {
      var authorized = Boolean(res[0] && res[1]);
      var parentInfo = res[2];
      var buttons = [];

      if (!authorized) {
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
      }

      return buttons;
    });
  },

  'card-badges': function (t, options) {
    return Promise.all([
      t.get('card', 'shared', 'parentInfo'),
      t.get('card', 'shared', 'children')
    ]).then(function (res) {
      var parentInfo = res[0];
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
