/**
 * Helper utilities for Location hierarchy traversal and path calculation.
 */

import type { LocationTreeNode } from '@/features/locations/types/location.types';

export interface BreadcrumbNodeItem {
  id: string;
  name: string;
  location_code: string;
  type_code: string;
  type_name: string;
}

/**
 * Recursively find the path from root down to the target location ID in the tree.
 */
export function findPathInTree(
  nodes: LocationTreeNode[] | undefined,
  targetId: string,
): BreadcrumbNodeItem[] | null {
  if (!nodes || nodes.length === 0) return null;

  for (const node of nodes) {
    const currentItem: BreadcrumbNodeItem = {
      id: node.id,
      name: node.name,
      location_code: node.location_code,
      type_code: node.type_code,
      type_name: node.type_name,
    };

    if (node.id === targetId) {
      return [currentItem];
    }

    if (node.children && node.children.length > 0) {
      const childPath = findPathInTree(node.children, targetId);
      if (childPath) {
        return [currentItem, ...childPath];
      }
    }
  }

  return null;
}

