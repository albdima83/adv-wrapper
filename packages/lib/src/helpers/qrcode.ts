import QRCode from "qrcode";

/**
 * Paint QR code with logo using the qrcode library
 */
export function generateQRCodeWithLogo(
	qrText: string,
	qrSize: number = 300,
	logoSrc?: string,
	logoSize?: number,
): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		// Create canvas to combine QR + logo
		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d");
		if (!context) {
			reject(new Error("Failed to get canvas context"));
			return;
		}

		canvas.width = qrSize;
		canvas.height = qrSize;

		// Generate QR code as data URL using the qrcode library
		QRCode.toDataURL(qrText, {
			width: qrSize,
			margin: 2,
			color: {
				dark: "#000000",
				light: "#FFFFFF",
			},
			errorCorrectionLevel: "H", // High error correction for logo overlay
		})
			.then((qrDataURL) => {
				// Function to finalize and return result
				const finalize = () => {
					const finalImg = new Image();
					finalImg.onload = () => resolve(finalImg);
					finalImg.onerror = () => reject(new Error("Failed to create final image"));
					finalImg.src = canvas.toDataURL("image/png");
					resolve(finalImg);
				};

				// Load QR code image
				const qrImg = new Image();
				qrImg.crossOrigin = "anonymous";
				qrImg.onload = () => {
					// Draw QR code on canvas
					context.drawImage(qrImg, 0, 0, qrSize, qrSize);

					if (logoSrc) {
						// Load and draw logo
						const logo = new Image();
						logo.crossOrigin = "anonymous";
						logo.onload = () => {
							try {
								const size = logoSize ?? qrSize * 0.2;
								const x = (qrSize - size) / 2;
								const y = (qrSize - size) / 2;

								// Add white background circle for logo (optional)
								const radius = size / 2 + 5;
								context.fillStyle = "white";
								context.beginPath();
								context.arc(qrSize / 2, qrSize / 2, radius, 0, 2 * Math.PI);
								context.fill();

								// Draw logo
								context.drawImage(logo, x, y, size, size);
								finalize();
							} catch {
								finalize();
							}
						};
						logo.onerror = () => {
							finalize();
						};
						logo.src = logoSrc;
					} else {
						finalize();
					}
				};
				qrImg.onerror = () => reject(new Error("Failed to load QR image"));
				qrImg.src = qrDataURL;
			})
			.catch((err) => {
				reject(new Error(`QR code generation failed: ${err}`));
			});
	});
}

/**
 * Generate simple QR code without logo
 */
export async function generateQRCode(
	qrText: string,
	qrSize: number = 300,
	options?: {
		margin?: number;
		color?: {
			dark?: string;
			light?: string;
		};
		errorCorrectionLevel?: "L" | "M" | "Q" | "H";
	},
): Promise<HTMLImageElement> {
	try {
		const qrDataURL = await QRCode.toDataURL(qrText, {
			width: qrSize,
			margin: options?.margin ?? 2,
			color: {
				dark: options?.color?.dark ?? "#000000",
				light: options?.color?.light ?? "#FFFFFF",
			},
			errorCorrectionLevel: options?.errorCorrectionLevel ?? "M",
		});

		return new Promise((resolve, reject) => {
			const img = new Image();
			img.onload = () => resolve(img);
			img.onerror = () => reject(new Error("Failed to create QR code image"));
			img.src = qrDataURL;
		});
	} catch (err) {
		throw new Error(`QR code generation failed: ${err}`);
	}
}

/**
 * Generate QR code as canvas element
 */
export async function generateQRCodeCanvas(
	qrText: string,
	qrSize: number = 300,
	options?: {
		margin?: number;
		color?: {
			dark?: string;
			light?: string;
		};
		errorCorrectionLevel?: "L" | "M" | "Q" | "H";
	},
): Promise<HTMLCanvasElement> {
	try {
		const canvas = document.createElement("canvas");

		await QRCode.toCanvas(canvas, qrText, {
			width: qrSize,
			margin: options?.margin ?? 2,
			color: {
				dark: options?.color?.dark ?? "#000000",
				light: options?.color?.light ?? "#FFFFFF",
			},
			errorCorrectionLevel: options?.errorCorrectionLevel ?? "M",
		});

		return canvas;
	} catch (err) {
		throw new Error(`QR code canvas generation failed: ${err}`);
	}
}

/**
 * Generate QR code as SVG string
 */
export async function generateQRCodeSVG(
	qrText: string,
	qrSize: number = 300,
	options?: {
		margin?: number;
		color?: {
			dark?: string;
			light?: string;
		};
		errorCorrectionLevel?: "L" | "M" | "Q" | "H";
	},
): Promise<string> {
	try {
		return await QRCode.toString(qrText, {
			type: "svg",
			width: qrSize,
			margin: options?.margin ?? 2,
			color: {
				dark: options?.color?.dark ?? "#000000",
				light: options?.color?.light ?? "#FFFFFF",
			},
			errorCorrectionLevel: options?.errorCorrectionLevel ?? "M",
		});
	} catch (err) {
		throw new Error(`QR code SVG generation failed: ${err}`);
	}
}

/**
 * Utility function to download QR code as image
 */
export async function downloadQRCode(
	qrText: string,
	filename: string = "qrcode.png",
	qrSize: number = 300,
	logoSrc?: string,
	logoSize?: number,
): Promise<void> {
	try {
		const img = await generateQRCodeWithLogo(qrText, qrSize, logoSrc, logoSize);

		// Create download link
		const link = document.createElement("a");
		link.download = filename;
		link.href = img.src;

		// Trigger download
		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);
	} catch (err) {
		throw new Error(`QR code download failed: ${err}`);
	}
}
