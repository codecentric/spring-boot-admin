/*
 * Copyright 2014-2026 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package de.codecentric.boot.admin.server.mcp.tools;

import java.util.Map;

import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;
import reactor.core.publisher.Mono;

/**
 * MCP tools for reading the info of registered Spring Boot applications.
 *
 * <ul>
 * <li>{@code get-info} — returns the content of the application's {@code /actuator/info}
 * endpoint (build, git and any custom info contributors)</li>
 * </ul>
 */
public class InfoTools {

	private final ActuatorClient actuatorClient;

	/**
	 * Creates a new {@code InfoTools} instance.
	 * @param actuatorClient the shared actuator call helper
	 */
	public InfoTools(ActuatorClient actuatorClient) {
		this.actuatorClient = actuatorClient;
	}

	/**
	 * Fetches the info of the named application by calling its {@code /actuator/info}
	 * endpoint. Nested entries are flattened to dotted keys such as
	 * {@code build.version}, which is useful for checking which version or commit an
	 * application runs.
	 * @param applicationName the registered application name (case-sensitive) or instance
	 * ID
	 * @return plain-text listing of the info entries, or an error message
	 */
	@McpTool(name = "get-info",
			annotations = @McpTool.McpAnnotations(readOnlyHint = true, destructiveHint = false, idempotentHint = true,
					openWorldHint = false),
			description = "Fetch the info of a registered Spring Boot application by calling its /actuator/info "
					+ "endpoint: build (artifact, version, time), git (branch, commit) and any custom info "
					+ "contributors. Nested entries are flattened to dotted keys such as build.version. "
					+ "Requires the info actuator endpoint to be exposed.")
	public Mono<String> getInfo(
			@McpToolParam(description = "The registered application name (case-sensitive) or instance ID",
					required = true) String applicationName) {
		return this.actuatorClient.query(applicationName, "/info", this::formatInfo);
	}

	private String formatInfo(String applicationName, Map<String, Object> body) {
		if (body.isEmpty()) {
			return "No info available for " + applicationName + ".";
		}
		StringBuilder sb = new StringBuilder("Info for ").append(applicationName).append(":");
		appendEntries(sb, "", body);
		return sb.toString();
	}

	private void appendEntries(StringBuilder sb, String prefix, Map<?, ?> entries) {
		for (Map.Entry<?, ?> entry : entries.entrySet()) {
			String key = prefix + entry.getKey();
			if (entry.getValue() instanceof Map<?, ?> nested && !nested.isEmpty()) {
				appendEntries(sb, key + ".", nested);
			}
			else {
				sb.append("\n  ").append(key).append(": ").append(entry.getValue());
			}
		}
	}

}
