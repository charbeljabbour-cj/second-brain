import {
	ClerkProvider,
	SignIn,
	SignedIn,
	SignedOut,
	UserButton,
	useAuth,
	useUser,
} from "@clerk/clerk-react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Component, type ReactNode, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { AuthTokenProvider, type GetAuthToken } from "./lib/auth-context";
import { createQueryClient } from "./lib/query-client";
import { createTRPCClient, trpc } from "./lib/trpc";
import { Workspace } from "./workspace";
import "./globals.css";

function Session({
	token,
	name,
	account,
}: { token: GetAuthToken; name: string; account?: ReactNode }) {
	const [client] = useState(createQueryClient);
	const [rpc] = useState(() => createTRPCClient(token));
	return (
		<trpc.Provider client={rpc} queryClient={client}>
			<QueryClientProvider client={client}>
				<AuthTokenProvider getToken={token}>
					<Workspace name={name} account={account} />
					<Toaster position="bottom-right" closeButton />
				</AuthTokenProvider>
			</QueryClientProvider>
		</trpc.Provider>
	);
}
function Account() {
	const { getToken, userId } = useAuth();
	const { user } = useUser();
	return (
		<Session key={userId} token={getToken} name={user?.firstName ?? ""} account={<UserButton />} />
	);
}
class Boundary extends Component<{ children: ReactNode }> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	render() {
		return this.state.failed ? (
			<div className="center">
				<h1>Something went wrong.</h1>
				<a href="/">Return to Today</a>
			</div>
		) : (
			this.props.children
		);
	}
}
const key = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY?.trim();
const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");
createRoot(root).render(
	<StrictMode>
		<Boundary>
			{key ? (
				<ClerkProvider publishableKey={key}>
					<SignedIn>
						<Account />
					</SignedIn>
					<SignedOut>
						<div className="center">
							<SignIn />
						</div>
					</SignedOut>
				</ClerkProvider>
			) : (
				<Session token={async () => null} name="" />
			)}
		</Boundary>
	</StrictMode>,
);
