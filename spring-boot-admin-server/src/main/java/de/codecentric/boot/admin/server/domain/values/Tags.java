/*
 * Copyright 2014-2023 the original author or authors.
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

package de.codecentric.boot.admin.server.domain.values;

import java.io.Serializable;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collector;

import lombok.Getter;
import org.jspecify.annotations.Nullable;
import org.springframework.util.StringUtils;

import static java.util.stream.Collectors.toMap;

@Getter
@lombok.EqualsAndHashCode
@lombok.ToString
public final class Tags implements Serializable {

	private static final Tags EMPTY = new Tags(Collections.emptyMap());

	private final Map<String, String> values;

	private Tags(Map<String, String> tags) {
		if (tags.isEmpty()) {
			this.values = Collections.emptyMap();
		}
		else {
			this.values = Collections.unmodifiableMap(new LinkedHashMap<>(tags));
		}
	}

	public static Tags empty() {
		return EMPTY;
	}

	public static Tags from(Map<String, ?> map) {
		return from(map, null);
	}

	@SuppressWarnings("unchecked")
	public static Tags from(Map<String, ?> map, @Nullable String prefix) {
		if (map.isEmpty()) {
			return empty();
		}

		if (StringUtils.hasText(prefix)) {
			Object nestedTags = map.get(prefix);
			if (nestedTags instanceof Map) {
				return from((Map<String, Object>) nestedTags);
			}

			String flatPrefix = prefix + ".";
			Map<String, String> flatTags = new LinkedHashMap<>();
			map.forEach((key, value) -> {
				if (key != null && key.regionMatches(true, 0, flatPrefix, 0, flatPrefix.length())) {
					String name = key.substring(flatPrefix.length());
					// Prefer the exact prefix regardless of the order of the metadata.
					if (key.startsWith(flatPrefix)) {
						flatTags.put(name, Objects.toString(value));
					}
					else {
						flatTags.putIfAbsent(name, Objects.toString(value));
					}
				}
			});
			return flatTags.isEmpty() ? empty() : new Tags(flatTags);
		}

		return new Tags(map.entrySet()
			.stream()
			.filter((e) -> e.getKey() != null)
			.collect(toLinkedHashMap(Map.Entry::getKey, (e) -> Objects.toString(e.getValue()))));
	}

	private static <T, K, U> Collector<T, ?, LinkedHashMap<K, U>> toLinkedHashMap(
			Function<? super T, ? extends K> keyMapper, Function<? super T, ? extends U> valueMapper) {
		return toMap(keyMapper, valueMapper, (u, v) -> {
			throw new IllegalStateException(String.format("Duplicate key %s", u));
		}, LinkedHashMap::new);
	}

	public Tags append(Tags other) {
		Map<String, String> newTags = new LinkedHashMap<>(this.values);
		newTags.putAll(other.values);
		return new Tags(newTags);
	}

}
