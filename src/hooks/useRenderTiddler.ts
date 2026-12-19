/* eslint-disable unicorn/no-null */
import { type RefObject, useContext, useEffect } from 'react';
import type { Widget } from 'tiddlywiki';
import { ParentWidgetContext } from './context';

export interface IUseRenderTiddlerOptions {
  /** Unmount the transclusion while true. */
  skip?: boolean;
  /** Variables scoped to the transclusion, e.g. currentTiddler for a template. */
  variables?: Record<string, string>;
  /** Overrides ParentWidgetContext. The parent should forward refreshChildren. */
  parentWidget?: Widget;
}

export function useRenderTiddler(
  tiddlerTitle: string,
  containerReference: RefObject<HTMLDivElement | null>,
  options?: IUseRenderTiddlerOptions,
) {
  const contextWidget = useContext(ParentWidgetContext);
  const parentWidget = options?.parentWidget ?? contextWidget;
  const skip = options?.skip === true;
  // Snapshot by value so inline variable bags and key order don't reset live widgets.
  const variables = options?.variables ?? {};
  const variablesJson = JSON.stringify(variables, Object.keys(variables).sort());

  useEffect(() => {
    const domNode = containerReference.current;
    if (skip || domNode === null) {
      return;
    }
    if (parentWidget === undefined) {
      throw new Error('useRenderTiddler requires options.parentWidget or a ParentWidgetContext provider.');
    }
    const { ownerDocument } = domNode;
    const transcludeWidgetNode = $tw.wiki.makeTranscludeWidget(tiddlerTitle, {
      document: ownerDocument,
      parentWidget,
      recursionMarker: 'yes',
      mode: 'block',
      importPageMacros: true,
      variables: JSON.parse(variablesJson) as Record<string, string>,
    });
    const tiddlerContainer = ownerDocument.createElement('div');
    const cleanup = () => {
      const index = parentWidget.children.indexOf(transcludeWidgetNode);
      if (index !== -1) {
        parentWidget.children.splice(index, 1);
      }
      try {
        transcludeWidgetNode.removeChildDomNodes();
      } finally {
        if (tiddlerContainer.parentNode === domNode) {
          domNode.removeChild(tiddlerContainer);
        }
      }
    };
    domNode.appendChild(tiddlerContainer);
    try {
      transcludeWidgetNode.render(tiddlerContainer, null);
      parentWidget.children.push(transcludeWidgetNode);
    } catch (error) {
      cleanup();
      throw error;
    }
    return cleanup;
  }, [tiddlerTitle, containerReference, parentWidget, skip, variablesJson]);
}
