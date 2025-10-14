/**
 * Checks if a Node is an Element
 * @param node
 * @returns
 */
export function isElement(node: Node): node is Element {
	return node.nodeType === Node.ELEMENT_NODE;
}
