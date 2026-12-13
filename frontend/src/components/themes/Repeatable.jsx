import React from 'react';

/**
 * Grid (or list) wrapper for one repeatable group.
 *
 * Every theme renders rows the same way: `<Repeatable coll={col} className="grid …">
 * {(row, i) => <Card/>}</Repeatable>`. The component owns the parts that must stay
 * consistent for Add / Remove / Duplicate / Reorder to work on ANY theme:
 *
 *  - the `data-edit-collection*` attributes the editor panel reads,
 *  - a `relative group` wrapper per row (so the hover toolbar can anchor),
 *  - the toolbar itself (`coll.tools(i)`),
 *  - the dashed "+ Add …" tile as the last grid cell.
 *
 * `coll` comes from `useSiteInlineEdit().coll({ group, path, defaults })`.
 */
export default function Repeatable({
  coll,
  as: Tag = 'div',
  className = '',
  itemClassName = '',
  tileClassName = '',
  children,
}) {
  if (!coll) return null;
  const { rows, attrs, tools, addTile, isRowHidden } = coll;
  return (
    <Tag {...attrs} className={className}>
      {rows.map((row, index) =>
        // A hidden whole row is a removed row written by the old Remove button:
        // skip it entirely, otherwise a visitor sees an empty card shell.
        isRowHidden && isRowHidden(index) ? null : (
          <div key={index} className={`relative group ${itemClassName}`.trim()}>
            {children(row, index)}
            {tools(index)}
          </div>
        )
      )}
      {addTile(tileClassName)}
    </Tag>
  );
}
