// Run with node --test test/useRenderTiddler.test.cjs (no plugin build needed).
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { compileFunction } = require('node:vm');
const { buildSync } = require('esbuild');
const { act, createElement, StrictMode } = require('react');
const { createRoot } = require('react-dom/client');

// Load the same public entry as the plugin, without writing to dist.
const bundle = buildSync({
  entryPoints: [require.resolve('../src/index.ts')],
  bundle: true,
  external: ['react'],
  format: 'cjs',
  tsconfigRaw: {},
  write: false,
});
const hooks = {};
compileFunction(bundle.outputFiles[0].text, ['require', 'exports'])(require, hooks);
const { ParentWidgetContext, useRenderTiddler } = hooks;

before(async () => {
  global.$tw = require('tiddlywiki').TiddlyWiki();
  $tw.boot.argv = ['--version'];
  await new Promise(resolve => $tw.boot.boot(resolve));
  // React DOM needs these browser APIs in addition to TiddlyWiki's fake DOM.
  global.document = $tw.fakeDocument;
  document.addEventListener = () => {};
  global.window = { document, HTMLIFrameElement: class {} };
  global.IS_REACT_ACT_ENVIRONMENT = true;
});

function mount() {
  const element = () => Object.assign(document.createElement('div'), { ownerDocument: document });
  const root = createRoot(element());
  const ref = { current: element() };
  function Probe({ title, options }) {
    useRenderTiddler(title, ref, options);
    return null;
  }
  return {
    ref,
    render(title, options, context) {
      const probe = createElement(Probe, { title, options });
      const provider = createElement(ParentWidgetContext.Provider, { value: context }, probe);
      act(() => root.render(createElement(StrictMode, null, provider)));
    },
    unmount: () => act(() => root.unmount()),
  };
}

test('template variables are local, stable by value and refresh with the explicit parent', () => {
  const { wiki } = $tw;
  wiki.addTiddler({ title: 'Card', text: '<<label>>: <<currentTiddler>> {{!!text}}' });
  wiki.addTiddler({ title: 'Target', text: 'before' });
  const parentWidget = wiki.makeWidget(null, { document });
  const context = wiki.makeWidget(null, { document });
  const { ref, render, unmount } = mount();
  render('Card', { parentWidget, variables: { label: 'Title', currentTiddler: 'Target' } }, context);
  assert.equal(ref.current.textContent, 'Title: Target before');
  assert.equal(context.children.length, 0);
  assert.equal(parentWidget.getVariable('label'), undefined);
  assert.equal(parentWidget.children.length, 1);
  const child = parentWidget.children[0];
  const wrapper = ref.current.firstChild;

  const variables = { currentTiddler: 'Target', label: 'Title' };
  render('Card', { parentWidget, variables });
  assert.equal(parentWidget.children[0], child);
  wiki.addTiddler({ title: 'Target', text: 'after' });
  assert.equal(parentWidget.refreshChildren({ Target: { modified: true } }), true);
  assert.equal(ref.current.textContent, 'Title: Target after');

  variables.label = 'New';
  render('Card', { parentWidget, variables });
  assert.equal(ref.current.textContent, 'New: Target after');
  assert.equal(wrapper.childNodes.length, 0);
  assert.equal(parentWidget.children.length, 1);
  assert.notEqual(parentWidget.children[0], child);
  unmount();
  assert.equal(parentWidget.children.length, 0);
  assert.equal(ref.current.childNodes.length, 0);
});

test('context, skip and cleanup preserve sibling widgets and unrelated DOM', () => {
  const parent = $tw.wiki.makeWidget(null, { document });
  const sibling = $tw.wiki.makeWidget(null, { document, parentWidget: parent });
  parent.children.push(sibling);
  const { ref, render, unmount } = mount();
  const container = ref.current;
  const marker = document.createTextNode('keep');
  container.appendChild(marker);
  function assertClean() {
    assert.equal(parent.children.length, 1);
    assert.equal(parent.children[0], sibling);
    assert.equal(container.childNodes.length, 1);
    assert.equal(container.firstChild, marker);
  }
  ref.current = null;
  render('First');
  ref.current = container;
  render('First', { skip: true });
  assertClean();
  render('First', undefined, parent);
  assert.equal(parent.children.length, 2);
  const child = parent.children[1];
  render('First', { variables: {} }, parent);
  assert.equal(parent.children[1], child);
  render('Second', undefined, parent);
  assert.equal(parent.children.length, 2);
  assert.notEqual(parent.children[1], child);
  render('Second', { skip: true }, parent);
  assertClean();
  render('Second', undefined, parent);
  ref.current = null;
  unmount();
  assertClean();
});

test('cleanup releases the wrapper and registration even when a child throws', () => {
  const parent = $tw.wiki.makeWidget(null, { document });
  const { ref, render, unmount } = mount();
  render('BrokenChild', undefined, parent);
  const failure = new Error('child cleanup failed');
  parent.children[0].removeChildDomNodes = () => { throw failure; };
  assert.throws(unmount, error => error === failure);
  assert.equal(parent.children.length, 0);
  assert.equal(ref.current.childNodes.length, 0);
});
