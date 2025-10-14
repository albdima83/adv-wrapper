import { CSSProperties, FunctionalComponent } from "preact";
import { useEffect } from "preact/hooks";

interface LoaderProps {
	size?: number;
	color?: string;
	variant?: "spinner" | "pulse" | "dots" | "ring";
	thickness?: number;
	fullscreen?: boolean;
	backgroundColor?: string;
	overlay?: boolean; // Whether to show the background overlay
	className?: string;
}

const Loader: FunctionalComponent<LoaderProps> = ({
	size = 48,
	color = "#fff",
	variant = "spinner",
	thickness = 8,
	fullscreen = true,
	backgroundColor = "rgba(0, 0, 0, 0.7)",
	overlay = true,
	className = "",
}) => {
	useEffect(() => {
		const existingStyle = document.getElementById("adv-loader-animations");

		if (!existingStyle) {
			const style = document.createElement("style");
			style.id = "adv-loader-animations";
			style.textContent = `
                @keyframes adv-spinner {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
                
                @keyframes adv-pulse {
                    0%, 100% { 
                        transform: scale(1);
                        opacity: 1;
                    }
                    50% { 
                        transform: scale(1.2);
                        opacity: 0.6;
                    }
                }
                
                @keyframes adv-dots {
                    0%, 20% { opacity: 0; transform: translateY(0); }
                    40% { opacity: 1; transform: translateY(-10px); }
                    80%, 100% { opacity: 0; transform: translateY(0); }
                }

                @keyframes adv-ring {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
            `;
			document.head.appendChild(style);
		}
	}, []);

	const containerStyle: CSSProperties = {
		position: fullscreen ? "fixed" : "absolute",
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		width: "100%",
		height: "100%",
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: overlay ? backgroundColor : "transparent",
		zIndex: 9999,
		pointerEvents: "all", // Prevent interactions with elements below
	};

	const getLoaderStyle = (): CSSProperties => {
		switch (variant) {
			case "spinner":
				return {
					width: size,
					height: size,
					border: `${size / thickness}px solid rgba(255, 255, 255, 0.2)`,
					borderTop: `${size / thickness}px solid ${color}`,
					borderRadius: "50%",
					animation: "adv-spinner 0.8s linear infinite",
				};

			case "pulse":
				return {
					width: size,
					height: size,
					backgroundColor: color,
					borderRadius: "50%",
					animation: "adv-pulse 1.5s ease-in-out infinite",
				};

			case "ring":
				return {
					width: size,
					height: size,
					border: `${size / thickness}px solid transparent`,
					borderTop: `${size / thickness}px solid ${color}`,
					borderBottom: `${size / thickness}px solid ${color}`,
					borderRadius: "50%",
					animation: "adv-ring 1.2s linear infinite",
				};

			case "dots":
				return {
					display: "flex",
					gap: size / 8,
					alignItems: "center",
				};

			default:
				return {};
		}
	};

	if (variant === "dots") {
		return (
			<div style={containerStyle} className={className}>
				<div style={getLoaderStyle()}>
					{[0, 1, 2].map((index) => (
						<div
							key={index}
							style={{
								width: size / 5,
								height: size / 5,
								backgroundColor: color,
								borderRadius: "50%",
								animation: `adv-dots 1.4s ease-in-out infinite`,
								animationDelay: `${index * 0.2}s`,
							}}
						/>
					))}
				</div>
			</div>
		);
	}

	return (
		<div style={containerStyle} className={className}>
			<div style={getLoaderStyle()} aria-label="Loading..." role="progressbar" />
		</div>
	);
};

export { Loader };
