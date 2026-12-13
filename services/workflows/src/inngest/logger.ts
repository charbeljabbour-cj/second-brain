import { createModuleLogger } from "@my-second-brain/shared";

type LogMetadata = Record<string, unknown>;

const baseLogger = createModuleLogger("workflows:inngest");

function metadataOrEmpty(metadata: LogMetadata | undefined): LogMetadata {
	return metadata ?? {};
}

export const inngestLogger = {
	info(message: string, metadata?: LogMetadata): void {
		baseLogger.info(metadataOrEmpty(metadata), message);
	},
	warn(message: string, metadata?: LogMetadata): void {
		baseLogger.warn(metadataOrEmpty(metadata), message);
	},
	error(message: string, metadata?: LogMetadata): void {
		baseLogger.error(metadataOrEmpty(metadata), message);
	},
};
