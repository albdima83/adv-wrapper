import { writeFileSync, mkdirSync, statSync, readdirSync } from "fs";
import { join, dirname } from "path";
import * as ts from "typescript";
import { readFileSync } from "fs";

/**
 * Ensures that a directory exists, creating it if necessary
 */
function ensureDirectoryExists(dirPath: string): void {
	try {
		mkdirSync(dirPath, { recursive: true });
	} catch (error) {
		if (error instanceof Error && "code" in error && error.code !== "EEXIST") {
			throw error;
		}
	}
}

/**
 * Writes a file and ensures the directory exists
 */
function writeFileWithDir(filePath: string, content: string, options?: any): void {
	ensureDirectoryExists(dirname(filePath));
	writeFileSync(filePath, content, options);
}

/**
 * Simple glob-like function to find files recursively
 */
function findFilesRecursively(dir: string, pattern: RegExp, maxDepth = 5): string[] {
	const results: string[] = [];

	function search(currentDir: string, depth: number) {
		if (depth > maxDepth) return;

		try {
			const items = readdirSync(currentDir, { withFileTypes: true });

			for (const item of items) {
				const fullPath = join(currentDir, item.name);

				if (item.isDirectory()) {
					search(fullPath, depth + 1);
				} else if (item.isFile() && pattern.test(item.name)) {
					results.push(fullPath);
				}
			}
		} catch {
			// Skip directories we can't read
		}
	}

	search(dir, 0);
	return results;
}

/**
 * Enhanced enum extraction with namespace support
 */
function extractEnumsFromNode(
	node: ts.Node,
	sourceFile: ts.SourceFile,
): Record<string, Record<string, string | number>> {
	const enums: Record<string, Record<string, string | number>> = {};

	function visit(node: ts.Node, namespacePath: string[] = []) {
		if (ts.isModuleDeclaration(node) && node.name) {
			// Handle namespace/module declarations
			const moduleName = node.name.text;
			const newNamespace = [...namespacePath, moduleName];

			if (node.body) {
				if (ts.isModuleBlock(node.body)) {
					// Module with block body
					ts.forEachChild(node.body, (child) => visit(child, newNamespace));
				} else {
					// Nested module
					visit(node.body, newNamespace);
				}
			}
			return;
		} else if (ts.isEnumDeclaration(node) && node.name) {
			// Handle enum declarations
			const enumName = node.name.text;
			const enumValues: Record<string, string | number> = {};

			node.members.forEach((member) => {
				if (ts.isEnumMember(member) && member.name) {
					const memberName = member.name.getText(sourceFile);

					if (member.initializer) {
						const initText = member.initializer.getText(sourceFile);
						// Try to parse as number, otherwise keep as string
						if (/^-?\d+$/.test(initText)) {
							enumValues[memberName] = parseInt(initText, 10);
						} else {
							// Remove quotes from string literals
							enumValues[memberName] = initText.replace(/['"]/g, "");
						}
					} else {
						// Auto-incremented enum value
						const prevValues = Object.values(enumValues);
						const lastNum =
							prevValues.length > 0
								? Math.max(...(prevValues.filter((v) => typeof v === "number") as number[]))
								: -1;
						enumValues[memberName] = lastNum + 1;
					}
				}
			});

			if (Object.keys(enumValues).length > 0) {
				// Create namespaced enum name
				const namespacedEnumName =
					namespacePath.length > 0
						? `${namespacePath.join("_")}_${enumName}`.replace(/[^a-zA-Z0-9_]/g, "_")
						: enumName;

				enums[namespacedEnumName] = enumValues;
				console.log(`Found enum: ${namespacedEnumName} (${Object.keys(enumValues).length} members)`);
			}
			return;
		} else if (ts.isInterfaceDeclaration(node) && node.name) {
			// Handle interface declarations that might contain nested enums
			const interfaceName = node.name.text;
			const newNamespace = [...namespacePath, interfaceName];

			// Visit interface members
			ts.forEachChild(node, (child) => visit(child, newNamespace));
			return;
		} else if (ts.isClassDeclaration(node) && node.name) {
			// Handle class declarations that might contain nested enums
			const className = node.name.text;
			const newNamespace = [...namespacePath, className];

			// Visit class members
			ts.forEachChild(node, (child) => visit(child, newNamespace));
			return;
		}

		// Continue visiting child nodes with current namespace
		ts.forEachChild(node, (child) => visit(child, namespacePath));
	}

	visit(node);
	return enums;
}

/**
 * Alternative approach with more precise namespace detection
 */
function extractEnumsWithPreciseNamespace(
	node: ts.Node,
	sourceFile: ts.SourceFile,
): Record<string, Record<string, string | number>> {
	const enums: Record<string, Record<string, string | number>> = {};
	const enumPositions = new Map<string, { line: number; column: number }>();

	function getPosition(node: ts.Node) {
		const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
		return { line: line + 1, column: character + 1 };
	}

	function buildFullNamespacePath(enumNode: ts.Node): string[] {
		const path: string[] = [];
		let current = enumNode.parent;

		while (current && current !== sourceFile) {
			if (ts.isModuleDeclaration(current) && current.name) {
				path.unshift(current.name.text);
			} else if (ts.isInterfaceDeclaration(current) && current.name) {
				path.unshift(current.name.text);
			} else if (ts.isClassDeclaration(current) && current.name) {
				path.unshift(current.name.text);
			}
			current = current.parent;
		}

		return path;
	}

	function visit(node: ts.Node) {
		if (ts.isEnumDeclaration(node) && node.name) {
			const enumName = node.name.text;
			const fullNamespace = buildFullNamespacePath(node);
			const position = getPosition(node);
			const enumValues: Record<string, string | number> = {};

			node.members.forEach((member) => {
				if (ts.isEnumMember(member) && member.name) {
					const memberName = member.name.getText(sourceFile);

					if (member.initializer) {
						const initText = member.initializer.getText(sourceFile);
						if (/^-?\d+$/.test(initText)) {
							enumValues[memberName] = parseInt(initText, 10);
						} else {
							enumValues[memberName] = initText.replace(/['"]/g, "");
						}
					} else {
						const prevValues = Object.values(enumValues);
						const lastNum =
							prevValues.length > 0
								? Math.max(...(prevValues.filter((v) => typeof v === "number") as number[]))
								: -1;
						enumValues[memberName] = lastNum + 1;
					}
				}
			});

			if (Object.keys(enumValues).length > 0) {
				// Create fully qualified name
				const qualifiedName =
					fullNamespace.length > 0
						? `${fullNamespace.join("_")}_${enumName}`.replace(/[^a-zA-Z0-9_]/g, "_")
						: enumName;

				// Check for duplicates by position and content
				const existingPos = enumPositions.get(qualifiedName);
				if (!existingPos || existingPos.line !== position.line || existingPos.column !== position.column) {
					enums[qualifiedName] = enumValues;
					enumPositions.set(qualifiedName, position);

					const namespaceInfo =
						fullNamespace.length > 0 ? ` in namespace: [${fullNamespace.join(".")}]` : " (global scope)";

					console.log(
						`Found enum: ${enumName}${namespaceInfo} -> ${qualifiedName} (${Object.keys(enumValues).length} members)`,
					);
				}
			}
		}

		ts.forEachChild(node, visit);
	}

	visit(node);
	return enums;
}

/**
 * Finds the Google IMA types declaration file
 */
function findGoogleImaTypesFile(): string {
	const possiblePaths = [
		// Standard @types package locations
		join(process.cwd(), "node_modules", "@types", "google_interactive_media_ads_types", "index.d.ts"),
		join(
			process.cwd(),
			"node_modules",
			"@types",
			"google_interactive_media_ads_types",
			"google_interactive_media_ads_types.d.ts",
		),
		// Alternative package locations
		join(process.cwd(), "node_modules", "google_interactive_media_ads_types", "index.d.ts"),
		join(
			process.cwd(),
			"node_modules",
			"google_interactive_media_ads_types",
			"google_interactive_media_ads_types.d.ts",
		),
	];

	// First try the standard paths
	for (const path of possiblePaths) {
		try {
			const stats = statSync(path);
			if (stats.isFile()) {
				console.log(`✅ Found at standard path: ${path}`);
				return path;
			}
		} catch {
			// Continue searching
		}
	}

	// Try to find it in pnpm directories
	try {
		const pnpmDir = join(process.cwd(), "node_modules", ".pnpm");
		const pnpmStats = statSync(pnpmDir);

		if (pnpmStats.isDirectory()) {
			console.log("🔍 Searching in pnpm directory...");

			// Look for directories that match the package name pattern
			const matches = findFilesRecursively(
				pnpmDir,
				/^index\.d\.ts$/,
				6, // Deeper search for pnpm structure
			).filter(
				(path) =>
					path.includes("google_interactive_media_ads_types") ||
					path.includes("google-interactive-media-ads-types"),
			);

			if (matches.length > 0) {
				console.log(`✅ Found via pnpm search: ${matches[0]}`);
				return matches[0];
			}
		}
	} catch {
		// pnpm directory doesn't exist or can't be read
	}

	// Last resort: search the entire node_modules for any matching file
	console.log("🔍 Performing deep search in node_modules...");
	try {
		const nodeModulesDir = join(process.cwd(), "node_modules");
		const deepMatches = findFilesRecursively(nodeModulesDir, /^(index\.d\.ts|google.*\.d\.ts)$/, 8).filter(
			(path) => path.includes("google") && path.includes("media") && path.includes("ads"),
		);

		if (deepMatches.length > 0) {
			console.log(`✅ Found via deep search: ${deepMatches[0]}`);
			console.log(`📝 All matches:`, deepMatches);
			return deepMatches[0];
		}
	} catch (error) {
		console.warn("⚠️ Deep search failed:", error);
	}

	throw new Error(
		`Could not find google_interactive_media_ads_types declaration file. 
        
Please ensure the package is installed:
  npm install --save-dev @types/google_interactive_media_ads_types
  
Or check if it's installed under a different name:
  ls node_modules/@types/ | grep google
        `,
	);
}

/**
 * Generates organized index file
 */
function generateIndexFile(enums: Record<string, Record<string, string | number>>): string {
	const enumNames = Object.keys(enums).sort();

	let content = `// Auto-generated exports from @types/google_interactive_media_ads_types\n`;
	content += `// Generated on ${new Date().toISOString()}\n\n`;

	// Group by complete namespace for better organization
	const grouped = new Map<string, string[]>();

	enumNames.forEach((enumName) => {
		const parts = enumName.split("_");
		let namespace = "Global";

		// Only group if we have a meaningful namespace (more than just the enum name)
		if (parts.length > 1) {
			// Take all parts except the last one as namespace
			namespace = parts.slice(0, -1).join("_");
		}

		if (!grouped.has(namespace)) {
			grouped.set(namespace, []);
		}
		grouped.get(namespace)!.push(enumName);
	});

	// Generate grouped exports
	for (const [namespace, names] of Array.from(grouped.entries()).sort()) {
		if (names.length > 0) {
			content += `// ${namespace} namespace (${names.length} enums)\n`;
			names.forEach((enumName) => {
				content += `export { ${enumName} } from "./${enumName}";\n`;
			});
			content += `\n`;
		}
	}

	// Add convenience re-exports
	content += `// Type helpers\n`;
	enumNames.forEach((enumName) => {
		content += `export type ${enumName}Values = keyof typeof ${enumName};\n`;
	});

	// Add namespace summary
	content += `\n// Namespace summary\n`;
	content += `export const NAMESPACE_SUMMARY = {\n`;
	for (const [namespace, names] of Array.from(grouped.entries()).sort()) {
		content += `  "${namespace}": [${names.map((name) => `"${name}"`).join(", ")}],\n`;
	}
	content += `} as const;\n`;

	return content;
}

async function extractGoogleImaTypes() {
	try {
		console.log("🔍 Extracting enums from google_interactive_media_ads_types...");

		// Find the types file
		const typesFilePath = findGoogleImaTypesFile();
		console.log(`📁 Found types file: ${typesFilePath}`);

		// Read and parse the TypeScript declaration file
		const sourceCode = readFileSync(typesFilePath, "utf-8");
		console.log(`📄 File size: ${sourceCode.length} characters`);

		const sourceFile = ts.createSourceFile(
			typesFilePath,
			sourceCode,
			ts.ScriptTarget.Latest,
			true, // setParentNodes - important for namespace detection
		);

		// Use the precise namespace extraction method
		const enums = extractEnumsWithPreciseNamespace(sourceFile, sourceFile);
		console.log(`📊 Found ${Object.keys(enums).length} enums:`, Object.keys(enums));

		if (Object.keys(enums).length === 0) {
			console.warn("⚠️ No enums found in the types file");
			console.log(
				"\n💡 Tip: The file might use different patterns or the enums might be in nested namespaces.",
			);
			return;
		}

		// Generate output directory
		const generatedDir = join(process.cwd(), "src", "generated", "google-ima-types");
		console.log(`📁 Creating output directory: ${generatedDir}`);
		ensureDirectoryExists(generatedDir);

		// Generate individual enum files
		for (const [enumName, enumValues] of Object.entries(enums)) {
			const fileName = `${enumName}.ts`;
			const filePath = join(generatedDir, fileName);

			let enumContent = `/** Auto-generated from @types/google_interactive_media_ads_types */\n`;
			enumContent += `export enum ${enumName} {\n`;

			// Sort entries for consistent output
			const sortedEntries = Object.entries(enumValues).sort(([a], [b]) => a.localeCompare(b));

			for (const [key, value] of sortedEntries) {
				if (typeof value === "number") {
					enumContent += `  ${key} = ${value},\n`;
				} else {
					enumContent += `  ${key} = "${value}",\n`;
				}
			}

			enumContent += `}\n\n`;

			// Add type export for convenience
			enumContent += `export type ${enumName}Values = keyof typeof ${enumName};\n`;

			writeFileWithDir(filePath, enumContent, { encoding: "utf-8" });
			console.log(`✅ Generated: ${fileName} (${Object.keys(enumValues).length} values)`);
		}

		// Generate organized index file
		const indexContent = generateIndexFile(enums);
		writeFileWithDir(join(generatedDir, "index.ts"), indexContent, { encoding: "utf-8" });
		console.log("✅ Generated: index.ts");

		// Generate a summary file
		const summaryContent = `// Extraction Summary
// Generated on: ${new Date().toISOString()}
// Source: ${typesFilePath}
// Total enums: ${Object.keys(enums).length}

export const EXTRACTION_SUMMARY = {
    generatedAt: "${new Date().toISOString()}",
    sourceFile: "${typesFilePath}",
    totalEnums: ${Object.keys(enums).length},
    enums: ${JSON.stringify(Object.keys(enums), null, 2)},
} as const;
`;

		writeFileWithDir(join(generatedDir, "summary.ts"), summaryContent, { encoding: "utf-8" });
		console.log("✅ Generated: summary.ts");

		console.log(`🎉 Successfully extracted ${Object.keys(enums).length} enums to ${generatedDir}`);
		console.log(`📦 Files generated: ${Object.keys(enums).length + 2} total`);
	} catch (error) {
		console.error("❌ Error extracting Google IMA types:", error);

		if (error instanceof Error) {
			console.error("Error details:", error.message);
			if (error.stack) {
				console.error("Stack trace:", error.stack);
			}
		}

		process.exit(1);
	}
}

// Handle uncaught exceptions
process.on("uncaughtException", (error) => {
	console.error("❌ Uncaught Exception:", error);
	process.exit(1);
});

process.on("unhandledRejection", (reason) => {
	console.error("❌ Unhandled Rejection:", reason);
	process.exit(1);
});

// Run the extraction
if (import.meta.url === `file://${process.argv[1]}`) {
	extractGoogleImaTypes().catch((error) => {
		console.error("❌ Script failed:", error);
		process.exit(1);
	});
}

export { extractGoogleImaTypes };
