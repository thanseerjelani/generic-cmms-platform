import type {
  CategoryListParams,
  MaterialListParams,
  StockRequestListParams,
  ToolIssueListParams,
} from '../types/inventory.types';

export const inventoryKeys = {
  all: ['inventory'] as const,
  categories: () => [...inventoryKeys.all, 'categories'] as const,
  categoryList: (params: CategoryListParams) =>
    [...inventoryKeys.categories(), params] as const,
  materials: () => [...inventoryKeys.all, 'materials'] as const,
  materialLists: () => [...inventoryKeys.materials(), 'list'] as const,
  materialList: (params: MaterialListParams) =>
    [...inventoryKeys.materialLists(), params] as const,
  stockRequests: () => [...inventoryKeys.all, 'stockRequests'] as const,
  stockRequestList: (params: StockRequestListParams) =>
    [...inventoryKeys.stockRequests(), params] as const,
  toolIssues: () => [...inventoryKeys.all, 'toolIssues'] as const,
  toolIssueList: (params: ToolIssueListParams) =>
    [...inventoryKeys.toolIssues(), params] as const,
};
