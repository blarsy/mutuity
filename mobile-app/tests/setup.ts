import "@testing-library/jest-native/extend-expect";
import "react-native-gesture-handler/jestSetup";
import "../src/i18n";

jest.mock("../src/components/RichTextField", () => {
	const mockReact = require("react");
	const { TextInput } = require("react-native");

	return {
		RichTextField: ({
			label,
			accessibilityLabel,
			value,
			onChange
		}: {
			label: string;
			accessibilityLabel: string;
			value: string;
			onChange: (value: string) => void;
		}) => mockReact.createElement(TextInput, {
			accessibilityLabel,
			value,
			onChangeText: onChange,
			multiline: true,
			placeholder: label
		})
	};
});

jest.mock("@react-native-community/netinfo", () =>
	require("@react-native-community/netinfo/jest/netinfo-mock")
);

jest.mock("expo-localization", () => ({
	getLocales: () => [{ languageCode: "en" }]
}));

// Never load native Sentry bindings or create a telemetry transport in Jest.
jest.mock("@sentry/react-native", () => ({
	init: jest.fn(),
	captureException: jest.fn(),
	wrap: jest.fn(component => component),
	reactNavigationIntegration: jest.fn(() => ({
		name: "ReactNavigation",
		registerNavigationContainer: jest.fn()
	}))
}));

jest.mock("react-native/Libraries/Animated/NativeAnimatedHelper", () => ({}), {
	virtual: true
});

jest.mock("expo-constants", () => {
	const localAppSettings = require("../config/environments/local.json");

	return {
		__esModule: true,
		default: {
			expoConfig: {
				version: "0.1.0",
				extra: {
					targetEnv: localAppSettings.targetEnv,
					appSettings: localAppSettings
				}
			}
		},
		expoConfig: {
			version: "0.1.0",
			extra: {
				targetEnv: localAppSettings.targetEnv,
				appSettings: localAppSettings
			}
		}
	};
});

jest.mock("@react-navigation/bottom-tabs", () => {
	const mockReact = require("react");
	const { View } = require("react-native");

	return {
		createBottomTabNavigator: () => ({
			Navigator: ({ children }: { children: any }) =>
				mockReact.createElement(mockReact.Fragment, null, children),
			Screen: ({ component: Component, children }: { component?: any; children?: any }) => {
				if (Component) {
					return mockReact.createElement(View, null, mockReact.createElement(Component));
				}

				if (typeof children === "function") {
					return mockReact.createElement(View, null, children());
				}

				return mockReact.createElement(View, null, children ?? null);
			}
		})
	};
});

jest.mock("react-native-maps", () => {
	const mockReact = require("react");
	const { View } = require("react-native");

	const MockMap = ({ children }: { children?: any }) => mockReact.createElement(View, null, children ?? null);
	const MockMarker = ({ children }: { children?: any }) => mockReact.createElement(View, null, children ?? null);

	return {
		__esModule: true,
		default: MockMap,
		Marker: MockMarker,
		PROVIDER_GOOGLE: "google"
	};
});

jest.mock("expo-font", () => ({
	isLoaded: () => true,
	loadAsync: async () => undefined,
	useFonts: () => [true, null]
}));

jest.mock("expo-image-picker", () => ({
	MediaTypeOptions: {
		Images: "Images"
	},
	requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
	requestCameraPermissionsAsync: async () => ({ granted: true }),
	launchImageLibraryAsync: async () => ({ canceled: true, assets: [] }),
	launchCameraAsync: async () => ({ canceled: true, assets: [] })
}));

jest.mock("expo-linear-gradient", () => {
	const mockReact = require("react");
	const { View } = require("react-native");

	return {
		LinearGradient: ({ children }: { children?: React.ReactNode }) =>
			mockReact.createElement(View, null, children ?? null)
	};
});

jest.mock("react-native-paper-dates", () => ({
  DatePickerModal: () => null,
  TimePickerModal: () => null
}));

jest.mock("react-native-safe-area-context", () => {
	const mockReact = require("react");
	const { View } = require("react-native");
	const insets = { top: 0, right: 0, bottom: 0, left: 0 };
	const frame = { x: 0, y: 0, width: 320, height: 640 };
	const SafeAreaInsetsContext = mockReact.createContext(insets);
	const SafeAreaFrameContext = mockReact.createContext(frame);

	return {
		SafeAreaInsetsContext,
		SafeAreaFrameContext,
		SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
			mockReact.createElement(View, null, children ?? null),
		SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
			mockReact.createElement(View, null, children ?? null),
		useSafeAreaInsets: () => insets,
		useSafeAreaFrame: () => frame
	};
});
